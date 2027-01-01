// Production-build HTTP checks against a disposable local database and server.
// No browser automation, external identity provider, or hosted database is used.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { access, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { randomToken, tokenHash, SESSION_TTL_SECONDS } from '../lib/google-auth.ts';

const project = fileURLToPath(new URL('../', import.meta.url));
const localHosts = ['localhost', '127.0.0.1'];
if (process.env.TEST_BASE_URL) {
  const supplied = new URL(process.env.TEST_BASE_URL);
  assert.ok(supplied.protocol === 'http:' && localHosts.includes(supplied.hostname), 'Access tests refuse hosted targets');
}

async function availablePort() {
  const listener = createServer();
  await new Promise((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', resolve);
  });
  const port = listener.address().port;
  await new Promise((resolve, reject) => listener.close(error => error ? reject(error) : resolve()));
  return port;
}

test('welcome, private dashboard, and remembered access over HTTP', { timeout: 120_000 }, async t => {
  await access(join(project, '.next', 'BUILD_ID')).catch(() => {
    throw new Error('Build the application first with npm run build:vercel');
  });
  const directory = await mkdtemp(join(tmpdir(), 'growthdosage-access-'));
  const databaseFile = join(directory, 'access.db');
  let sqlite;
  let server;
  let exited;
  let startupError;
  let logs = '';
  try {
    sqlite = new DatabaseSync(databaseFile);
    sqlite.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=10000;');
    for (const file of (await readdir(join(project, 'drizzle'))).filter(file => file.endsWith('.sql')).sort()) {
      sqlite.exec(await readFile(join(project, 'drizzle', file), 'utf8'));
    }
    const reader = 'google:access-reader';
    const otherReader = 'google:access-other';
    const privateName = 'QA_PRIVATE_READER_HTTP_ACCESS';
    for (const [id, name] of [[reader, privateName], [otherReader, 'QA_OTHER_READER']]) {
      sqlite.prepare('INSERT INTO readers VALUES (?, ?)').run(id, Date.now());
      sqlite.prepare('INSERT INTO google_accounts VALUES (?, ?, ?)').run(id, `${id.slice(7)}@example.test`, name);
    }
    const tokens = { valid: randomToken(), other: randomToken(), expired: randomToken(), revoked: randomToken(), unknown: randomToken() };
    const hashes = Object.fromEntries(await Promise.all(Object.entries(tokens).map(async ([name, value]) => [name, await tokenHash(value)])));
    const originalExpiry = Date.now() + 3_600_000;
    for (const [name, user, expiry] of [['valid', reader, originalExpiry], ['other', otherReader, originalExpiry], ['expired', reader, Date.now() - 1000], ['revoked', reader, originalExpiry]]) {
      sqlite.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(hashes[name], user, expiry);
    }
    sqlite.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashes.revoked);
    sqlite.prepare('INSERT INTO progress VALUES (?, ?, ?, ?, ?)').run(reader, 42, 1, 7, Date.now());
    const storedProgress = { 42: { checked: true, revision: 7 } };
    const cookie = name => `growthdosage_session=${tokens[name]}`;
    const port = await availablePort();
    const base = `http://localhost:${port}`;
    assert.ok(localHosts.includes(new URL(base).hostname));

    const environment = {
      ...process.env,
      NODE_ENV: 'production',
      APP_URL: base,
      TURSO_DATABASE_URL: `file:${databaseFile}`,
      GOOGLE_CLIENT_ID: 'local-access-test-client',
      GOOGLE_CLIENT_SECRET: 'local-access-test-only',
    };
    // Never inherit production database/hosting configuration into the fixture.
    delete environment.VERCEL;
    delete environment.TURSO_AUTH_TOKEN;
    delete environment.VERCEL_PROJECT_PRODUCTION_URL;
    server = spawn(process.execPath, [join(project, 'node_modules/next/dist/bin/next'), 'start', '--hostname', '127.0.0.1', '--port', String(port)], {
      cwd: project, env: environment, stdio: ['ignore', 'pipe', 'pipe'],
    });
    exited = new Promise(resolve => server.once('exit', resolve));
    server.once('error', error => { startupError = error; });
    const capture = chunk => { logs = (logs + chunk.toString()).slice(-16_000); };
    server.stdout.on('data', capture);
    server.stderr.on('data', capture);
    const request = (path, options = {}) => {
      const url = new URL(path, base);
      assert.equal(url.origin, base, 'Access tests may only request their own local server');
      return fetch(url, { ...options, redirect: 'manual', signal: AbortSignal.timeout(10_000) });
    };
    const deadline = Date.now() + 60_000;
    let ready = false;
    while (Date.now() < deadline) {
      if (startupError) throw startupError;
      if (server.exitCode !== null || server.signalCode !== null) throw new Error(`Local server stopped before readiness:\n${logs}`);
      try {
        const response = await fetch(base, { redirect: 'manual', signal: AbortSignal.timeout(1000) });
        if (response.status === 200) { await response.arrayBuffer(); ready = true; break; }
        await response.arrayBuffer();
      } catch { /* The child is still starting. */ }
      await delay(200);
    }
    assert.ok(ready, `Local server did not become ready within 60 seconds:\n${logs}`);

    const privateResponse = response => {
      assert.match(response.headers.get('cache-control') ?? '', /private/);
      assert.match(response.headers.get('cache-control') ?? '', /no-store/);
    };
    const redirectedTo = (response, path) => {
      assert.equal(response.status, 307);
      assert.equal(new URL(response.headers.get('location'), base).pathname, path);
    };
    const noPrivateContent = body => {
      assert.ok(!body.includes(privateName), 'Anonymous response exposed a private account name');
      assert.ok(!body.includes('360-day reading tracker'), 'Anonymous response exposed the tracker');
      assert.ok(!body.includes('Day 1, Genesis chapter 1'), 'Anonymous response exposed chapter controls');
    };

    await t.test('public welcome and direct dashboard access stay separate', async () => {
      const home = await request('/');
      assert.equal(home.status, 200);
      const html = await home.text();
      assert.match(html, /Create account/);
      assert.match(html, /Sign in with Google/);
      noPrivateContent(html);
      const dashboard = await request('/dashboard');
      redirectedTo(dashboard, '/');
      noPrivateContent(await dashboard.text());
      // Next requires an empty cache-key parameter when no router headers are sent.
      const rsc = await request('/dashboard?_rsc=', { headers: { RSC: '1' } });
      const stream = await rsc.text();
      assert.ok([200, 307].includes(rsc.status));
      if (rsc.status === 307) redirectedTo(rsc, '/');
      else assert.match(stream, /NEXT_REDIRECT/, 'RSC response must redirect rather than render the dashboard');
      noPrivateContent(stream);
    });

    await t.test('returning readers open the private dashboard and only their progress', async () => {
      const headers = { Cookie: cookie('valid') };
      redirectedTo(await request('/', { headers }), '/dashboard');
      const dashboard = await request('/dashboard', { headers });
      assert.equal(dashboard.status, 200);
      privateResponse(dashboard);
      const html = await dashboard.text();
      assert.ok(html.includes(privateName));
      assert.match(html, /360-day reading tracker/);
      assert.doesNotMatch(html, /Make this journey yours/);
      const progress = await request('/api/progress', { headers });
      assert.equal(progress.status, 200);
      privateResponse(progress);
      assert.deepEqual((await progress.json()).progress, storedProgress);
      assert.deepEqual((await (await request('/api/progress', { headers: { Cookie: cookie('other') } })).json()).progress, {});
    });

    await t.test('absent, malformed, expired, revoked, unknown, and duplicate cookies cannot open private data', async () => {
      const invalid = ['', 'growthdosage_session=invalid', cookie('expired'), cookie('revoked'), cookie('unknown'), `${cookie('valid')}; ${cookie('valid')}`];
      for (const value of invalid) {
        const headers = value ? { Cookie: value } : {};
        const home = await request('/', { headers });
        assert.equal(home.status, 200);
        noPrivateContent(await home.text());
        const dashboard = await request('/dashboard', { headers });
        redirectedTo(dashboard, '/');
        noPrivateContent(await dashboard.text());
        const api = await request('/api/progress', { headers });
        assert.equal(api.status, 401);
        privateResponse(api);
        noPrivateContent(await api.text());
        const renewal = await request('/auth/session', { method: 'POST', headers: { ...headers, Origin: base } });
        assert.equal(renewal.status, 401);
        assert.equal(renewal.headers.get('set-cookie'), null);
      }
    });

    let rememberedCookie;
    await t.test('renewal preserves the account and progress and provides a persistent cookie', async () => {
      const renewed = await request('/auth/session', { method: 'POST', headers: { Cookie: cookie('valid'), Origin: base } });
      assert.equal(renewed.status, 200);
      privateResponse(renewed);
      assert.deepEqual(await renewed.json(), { renewed: true });
      const header = renewed.headers.getSetCookie().find(value => value.startsWith('growthdosage_session='));
      assert.ok(header);
      assert.match(header, /Path=\/; HttpOnly; SameSite=Lax/);
      assert.ok(header.includes(`Max-Age=${SESSION_TTL_SECONDS}`));
      rememberedCookie = header.split(';')[0];
      assert.equal(rememberedCookie, cookie('valid'), 'Renewal must not break other tabs or queued saves');
      const expiry = sqlite.prepare('SELECT expires_at FROM sessions WHERE token_hash = ?').get(hashes.valid).expires_at;
      assert.ok(expiry > originalExpiry);
      assert.ok(expiry > Date.now() + (SESSION_TTL_SECONDS - 60) * 1000);
      redirectedTo(await request('/', { headers: { Cookie: rememberedCookie } }), '/dashboard');
      assert.deepEqual((await (await request('/api/progress', { headers: { Cookie: rememberedCookie } })).json()).progress, storedProgress);
      const again = await request('/auth/session', { method: 'POST', headers: { Cookie: rememberedCookie, Origin: base } });
      assert.equal(again.status, 200);
      assert.deepEqual(await again.json(), { renewed: false });
      assert.equal(again.headers.get('set-cookie'), null);
    });

    await t.test('renewal rejects cross-origin requests and incorrect methods', async () => {
      assert.equal((await request('/auth/session', { headers: { Cookie: cookie('valid') } })).status, 405);
      for (const headers of [{ Origin: 'https://foreign.example' }, { Origin: base, 'Sec-Fetch-Site': 'cross-site' }]) {
        const response = await request('/auth/session', { method: 'POST', headers: { Cookie: cookie('valid'), ...headers } });
        assert.equal(response.status, 403);
        assert.equal(response.headers.get('set-cookie'), null);
      }
    });

    await t.test('sign-out revokes remembered access while retaining saved readings', async () => {
      assert.ok(rememberedCookie);
      const logout = await request('/auth/logout', { method: 'POST', headers: { Cookie: rememberedCookie, Origin: base } });
      assert.equal(logout.status, 303);
      assert.equal(new URL(logout.headers.get('location'), base).pathname, '/');
      assert.ok(logout.headers.getSetCookie().some(value => value.startsWith('growthdosage_session=;') && value.includes('Max-Age=0')));
      redirectedTo(await request('/dashboard', { headers: { Cookie: rememberedCookie } }), '/');
      assert.equal((await request('/api/progress', { headers: { Cookie: rememberedCookie } })).status, 401);
      assert.equal((await request('/auth/session', { method: 'POST', headers: { Cookie: rememberedCookie, Origin: base } })).status, 401);
      assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM sessions WHERE token_hash = ?').get(hashes.valid).n, 0);
      assert.deepEqual({ ...sqlite.prepare('SELECT checked, revision FROM progress WHERE user_id = ? AND assignment_id = 42').get(reader) }, { checked: 1, revision: 7 });
      const home = await request('/');
      assert.equal(home.status, 200);
      noPrivateContent(await home.text());
    });
  } finally {
    if (server?.pid && server.exitCode === null && server.signalCode === null) {
      server.kill('SIGTERM');
      const ended = await Promise.race([exited.then(() => true), delay(5000, false, { ref: false })]);
      if (!ended) {
        server.kill('SIGKILL');
        await Promise.race([exited, delay(2000, undefined, { ref: false })]);
      }
    }
    sqlite?.close();
    await rm(directory, { recursive: true, force: true });
  }
});
