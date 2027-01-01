// Local built Worker or Next.js only. Seed hashed test sessions directly in local SQLite;
// production has no test sign-in route and never trusts identity headers.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, readdir } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { randomToken, tokenHash } from '../lib/google-auth.ts';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:8787';
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(base).hostname), 'Integration tests must never target a hosted application');
const run = Date.now();
const alice = `google:qa-alice-${run}`, bob = `google:qa-bob-${run}`;
const tokens = {[alice]:randomToken(),[bob]:randomToken()};
let databasePath = process.env.TEST_SQLITE_PATH;
if (!databasePath) {
  const files=(await readdir('.wrangler/state/v3/d1/miniflare-D1DatabaseObject')).filter(f=>f.endsWith('.sqlite') && f !== 'metadata.sqlite');
  assert.equal(files.length,1,'Select an unambiguous local D1 database');
  databasePath = `.wrangler/state/v3/d1/miniflare-D1DatabaseObject/${files[0]}`;
}
const sqlite=new DatabaseSync(databasePath);
sqlite.exec('PRAGMA busy_timeout=10000');
for(const user of [alice,bob]) {
  sqlite.prepare('INSERT INTO readers (user_id,created_at) VALUES (?,?)').run(user,Date.now());
  sqlite.prepare('INSERT INTO google_accounts (user_id,email,display_name) VALUES (?,?,?)').run(user,`${user.slice(7)}@example.test`,user===alice?'Alice':'Bob');
  sqlite.prepare('INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)').run(await tokenHash(tokens[user]),user,Date.now()+3600000);
}
sqlite.close();
const identity = user => ({cookie:`growthdosage_session=${tokens[user]}`});
async function read(user) { return fetch(`${base}/api/progress`, {headers:user ? identity(user) : {},signal:AbortSignal.timeout(15000)}); }
async function write(user,id,checked,revision,extra={},attempt=0) {
  const response = await fetch(`${base}/api/progress`,{method:'PUT',headers:{...identity(user),'Content-Type':'application/json',Origin:base,...extra},body:JSON.stringify({userId:user,id,checked,revision}),signal:AbortSignal.timeout(15000)});
  const text = await response.text();
  if (response.status === 503 && text.includes('worker restarted mid-request') && attempt < 2) return write(user,id,checked,revision,extra,attempt+1);
  if (response.status >= 500) console.error('Server failure:',text);
  return response;
}
assert.equal((await read()).status,401);
assert.equal((await fetch(`${base}/api/progress`,{headers:{'oai-authenticated-user-id':alice,'oai-authenticated-user-email':'alice@example.test'}})).status,401,'ChatGPT/forged headers cannot sign in');
assert.deepEqual((await (await read(alice)).json()).progress,{});
assert.equal((await write(alice,0,true,0)).status,200);
assert.equal((await (await read(alice)).json()).progress[0].checked,true);
assert.deepEqual((await (await read(bob)).json()).progress,{});
assert.equal((await write(alice,0,true,0)).status,200,'dropped-response retry is idempotent');
assert.equal((await write(alice,0,false,0)).status,409,'stale write rejected');
assert.equal((await write(alice,0,false,1)).status,200);
assert.equal((await write(alice,1800,true,0)).status,400);
assert.equal((await write(alice,-1,true,0)).status,400);
assert.equal((await write(alice,1,'true',0)).status,400);
assert.equal((await write(alice,1,true,0,{Origin:'https://wrong.example'})).status,403);
assert.equal((await write(bob,1,true,0)).status,200);
assert.equal((await (await read(alice)).json()).progress[1],undefined);
console.log('PASS API: authentication, account isolation, persistence, retries, conflicts, validation, CSRF.');

await mkdir('outputs',{recursive:true});
const browser = await chromium.launch({headless:true, channel:'msedge'});
try {
  const ctx = await browser.newContext({viewport:{width:1440,height:1100}});
  await ctx.addCookies([{name:'growthdosage_session',value:tokens[alice],url:base,httpOnly:true,sameSite:'Lax'}]);
  const page = await ctx.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base);await page.getByText('All changes saved',{exact:true}).waitFor();
  await page.screenshot({path:'outputs/desktop.png',fullPage:false});
  for(const chapter of ['Genesis chapter 1','Genesis chapter 2','Genesis chapter 3','Genesis chapter 4','Matthew chapter 1']) {
    await page.getByRole('checkbox',{name:`Day 1, ${chapter}`,exact:true}).check();
  }
  await page.getByText('All changes saved',{exact:true}).waitFor();
  assert.match(await page.locator('#day-1').innerText(),/Completed/);
  await page.reload();await page.getByText('All changes saved',{exact:true}).waitFor();
  assert.equal(await page.locator('#day-2 .day-summary').getAttribute('aria-expanded'),'true');
  await page.locator('#day-1 .day-summary').click();
  assert.equal(await page.locator('#day-1 input:checked').count(),5);
  await page.getByRole('checkbox',{name:'Day 1, Genesis chapter 1',exact:true}).uncheck();
  await page.getByText('All changes saved',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Continue reading',exact:true}).click();
  assert.equal(await page.locator('#day-1 .day-summary').getAttribute('aria-expanded'),'true');
  // Failed saves remain visible and survive refresh via a per-account outbox.
  await page.route('**/api/progress',route=>route.request().method()==='PUT'?route.abort():route.continue());
  await page.getByRole('checkbox',{name:'Day 1, Genesis chapter 1',exact:true}).check();
  await page.locator('.notice[role="alert"]').waitFor();
  await page.reload();await page.locator('.notice[role="alert"]').waitFor();
  await page.locator('#day-1 .day-summary').click();
  assert.equal(await page.getByRole('checkbox',{name:'Day 1, Genesis chapter 1',exact:true}).isChecked(),true);
  await page.unroute('**/api/progress');await page.getByRole('button',{name:'Retry',exact:true}).click();
  await page.getByText('All changes saved',{exact:true}).waitFor();
  assert.equal((await (await read(alice)).json()).progress[0].checked,true);
  // A second browser context sees the same account's cloud record.
  const device = await browser.newContext({viewport:{width:390,height:844}});
  await device.addCookies([{name:'growthdosage_session',value:tokens[alice],url:base,httpOnly:true,sameSite:'Lax'}]);
  const mobile = await device.newPage();await mobile.goto(base);await mobile.getByText('All changes saved',{exact:true}).waitFor();
  assert.equal(await mobile.locator('#day-2 .day-summary').getAttribute('aria-expanded'),'true');
  assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await mobile.screenshot({path:'outputs/mobile.png',fullPage:true});
  await mobile.getByLabel('Jump to reading days').selectOption('23');
  await mobile.locator('#day-360 .day-summary').click();
  assert.equal(await mobile.locator('#day-360 input').count(),5);
  const anonymous = await browser.newContext();const visitor = await anonymous.newPage();
  await visitor.goto(base);assert.equal(await visitor.getByRole('checkbox').count(),0);
  assert.equal(await visitor.getByRole('region',{name:'360-day reading tracker',exact:true}).count(),0);
  assert.equal(await visitor.getByRole('link',{name:'Sign in with Google',exact:true}).getAttribute('target'),'_top');
  assert.equal(await visitor.getByRole('link',{name:'Sign in with Google',exact:true}).getAttribute('href'),'/auth/google');
  await visitor.getByRole('button',{name:'Create account',exact:true}).click();
  assert.equal(await visitor.getByRole('link',{name:'Sign up with Google',exact:true}).getAttribute('href'),'/auth/google');
  await visitor.goto(`${base}/dashboard`);assert.equal(new URL(visitor.url()).pathname,'/');
  assert.equal(await visitor.getByRole('checkbox').count(),0);
  assert.equal(await visitor.title(),'growthdosage');
  await page.getByRole('button',{name:'Sign out',exact:true}).click();
  await page.getByRole('link',{name:'Sign in with Google',exact:true}).waitFor();
  assert.equal((await read(alice)).status,401,'sign-out invalidates the server session');
  assert.deepEqual(errors,[]);
  console.log('PASS browser: five-chapter completion, refresh, continuity, undo, interrupted-save recovery, second-device sync, day 360, anonymous protection, mobile overflow, no runtime errors.');
} finally {await browser.close();}
