import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { libsqlDatabase } from '../lib/libsql-database.ts';
import { startGoogleSignIn, currentReader, authCookie, tokenHash, randomToken } from '../lib/google-auth.ts';

test('libSQL migrations are repeatable; batches return rows/change counts and roll back atomically', async () => {
  const client = createClient({ url: 'file::memory:' });
  try {
    for (let i = 0; i < 2; i++) await migrate(drizzle(client), { migrationsFolder: './drizzle' });
    const db = libsqlDatabase(client);
    const rows = await db.batch([
      db.prepare('INSERT INTO readers VALUES (?, ?)').bind('alice', Date.now()),
      db.prepare('INSERT INTO progress VALUES (?, ?, ?, ?, ?)').bind('alice', 0, 1, 1, Date.now()),
      db.prepare('SELECT checked, revision FROM progress WHERE user_id = ?').bind('alice'),
    ]);
    assert.equal(rows[1].meta.changes, 1);
    assert.deepEqual(rows[2].results, [{ checked: 1, revision: 1 }]);
    await assert.rejects(db.batch([
      db.prepare('INSERT INTO readers VALUES (?, ?)').bind('bob', Date.now()),
      db.prepare('INSERT INTO readers VALUES (?, ?)').bind('alice', Date.now()),
    ]));
    assert.equal(await db.prepare('SELECT * FROM readers WHERE user_id = ?').bind('bob').first(), null);
    assert.deepEqual((await db.prepare('DELETE FROM progress RETURNING assignment_id').all()).results, [{ assignment_id: 0 }]);
  } finally { client.close(); }
});

test('libSQL supports browser-bound OAuth attempts and hashed sessions with expiry', async () => {
  const client = createClient({ url: 'file::memory:' });
  try {
    await migrate(drizzle(client), { migrationsFolder: './drizzle' });
    const DB = libsqlDatabase(client);
    const env = { DB, APP_URL: 'https://growthdosage.test', GOOGLE_CLIENT_ID: 'test-client', GOOGLE_CLIENT_SECRET: 'test-secret' };
    const response = await startGoogleSignIn(new Request(`${env.APP_URL}/auth/google`), env);
    assert.equal(response.status, 302);
    const state = new URL(response.headers.get('location')).searchParams.get('state');
    const attempt = await DB.prepare('DELETE FROM oauth_attempts WHERE state_hash = ? RETURNING nonce').bind(await tokenHash(state)).first();
    assert.ok(attempt.nonce);
    assert.equal(await DB.prepare('DELETE FROM oauth_attempts WHERE state_hash = ? RETURNING nonce').bind(await tokenHash(state)).first(), null);
    const token = randomToken();
    await DB.batch([
      DB.prepare('INSERT INTO readers VALUES (?, ?)').bind('google:alice', Date.now()),
      DB.prepare('INSERT INTO google_accounts VALUES (?, ?, ?)').bind('google:alice', 'alice@example.test', 'Alice'),
      DB.prepare('INSERT INTO sessions VALUES (?, ?, ?)').bind(await tokenHash(token), 'google:alice', Date.now() + 60_000),
    ]);
    const cookie = authCookie(env, 'session', token, 60).split(';')[0];
    assert.equal((await currentReader(cookie, env)).displayName, 'Alice');
    await DB.prepare('UPDATE sessions SET expires_at = 0').run();
    assert.equal(await currentReader(cookie, env), null);
  } finally { client.close(); }
});
