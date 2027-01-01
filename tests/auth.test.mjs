import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { generateKeyPair, exportJWK, createLocalJWKSet, SignJWT } from 'jose';
import { startGoogleSignIn, finishGoogleSignIn, currentReader, endSession, renewSession, verifyGoogleIdentity, authCookie, randomToken, tokenHash, SESSION_TTL_SECONDS } from '../lib/google-auth.ts';

const {privateKey,publicKey}=await generateKeyPair('RS256');
const jwk=await exportJWK(publicKey);jwk.kid='test-key';jwk.alg='RS256';
const keys=createLocalJWKSet({keys:[jwk]});
function setup() {
  const sqlite=new DatabaseSync(':memory:');sqlite.exec('PRAGMA foreign_keys=ON');
  for(const file of readdirSync(new URL('../drizzle/',import.meta.url)).filter(f=>f.endsWith('.sql')).sort()) sqlite.exec(readFileSync(new URL(`../drizzle/${file}`,import.meta.url),'utf8'));
  const DB={prepare(sql){let values=[];const statement={bind(...args){values=args;return statement;},async first(){return sqlite.prepare(sql).get(...values)??null;},async run(){const r=sqlite.prepare(sql).run(...values);return {meta:{changes:Number(r.changes)},results:[]};},async all(){return {results:sqlite.prepare(sql).all(...values)};}};return statement;},async batch(statements){sqlite.exec('BEGIN');try{const rows=[];for(const s of statements)rows.push(await s.run());sqlite.exec('COMMIT');return rows;}catch(e){sqlite.exec('ROLLBACK');throw e;}}};
  return {env:{DB,APP_URL:'https://growthdosage.test',GOOGLE_CLIENT_ID:'test-client',GOOGLE_CLIENT_SECRET:'test-only-secret'},sqlite};
}
function cookie(response,kind) {return response.headers.getSetCookie().find(c=>c.startsWith(`__Host-growthdosage_${kind}=`))?.split(';')[0];}
async function begin(env) {
  const response=await startGoogleSignIn(new Request(`${env.APP_URL}/auth/google`),env);
  assert.equal(response.status,302);
  const url=new URL(response.headers.get('location'));
  return {response,url,cookie:cookie(response,'oauth'),state:url.searchParams.get('state'),nonce:url.searchParams.get('nonce')};
}
async function idToken(nonce,overrides={}) {
  return new SignJWT({email:'alice@example.test',email_verified:true,name:'Alice',nonce,...overrides})
    .setProtectedHeader({alg:'RS256',kid:'test-key'}).setSubject(overrides.sub??'alice').setIssuer(overrides.iss??'https://accounts.google.com')
    .setAudience(overrides.aud??'test-client').setIssuedAt().setExpirationTime(overrides.exp??'5m').sign(privateKey);
}
function callback(env,start,query='code=test-code') {return new Request(`${env.APP_URL}/auth/google/callback?state=${start.state}&${query}`,{headers:{cookie:start.cookie}});}
test('OAuth redirect uses state, nonce, PKCE, minimal scopes and secure browser binding',async()=>{
  const {env,sqlite}=setup();const s=await begin(env);
  assert.equal(s.url.origin,'https://accounts.google.com');
  assert.equal(s.url.searchParams.get('redirect_uri'),'https://growthdosage.test/auth/google/callback');
  assert.equal(s.url.searchParams.get('scope'),'openid email profile');
  assert.equal(s.url.searchParams.get('code_challenge_method'),'S256');
  assert.match(s.response.headers.get('set-cookie'),/HttpOnly; SameSite=Lax; Max-Age=600; Secure/);
  const attempt=sqlite.prepare('SELECT * FROM oauth_attempts').get();
  assert.notEqual(attempt.state_hash,s.state);
  assert.equal(s.url.searchParams.get('code_challenge'),await tokenHash(attempt.verifier));
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM sessions').get().n,0);
});
test('Google callback validates signed identity, creates hashed session, and cannot replay',async()=>{
  const {env,sqlite}=setup();const s=await begin(env);let calls=0;
  const response=await finishGoogleSignIn(callback(env,s),env,{keys,fetch:async(url,options)=>{
    calls++;assert.equal(url,'https://oauth2.googleapis.com/token');
    assert.equal(options.body.get('client_secret'),'test-only-secret');assert.ok(options.body.get('code_verifier'));
    return Response.json({id_token:await idToken(s.nonce)});
  }});
  assert.equal(response.headers.get('location'),'https://growthdosage.test/dashboard');
  const sessionCookie=cookie(response,'session');assert.ok(sessionCookie);
  assert.match(response.headers.getSetCookie().find(c=>c.startsWith('__Host-growthdosage_session=')),new RegExp(`Max-Age=${SESSION_TTL_SECONDS}; Secure$`));
  assert.deepEqual({...await currentReader(sessionCookie,env)},{userId:'google:alice',email:'alice@example.test',displayName:'Alice'});
  const row=sqlite.prepare('SELECT * FROM sessions').get();
  assert.equal(row.token_hash,await tokenHash(sessionCookie.split('=')[1]));
  assert.ok(!row.token_hash.includes(sessionCookie.split('=')[1]));
  const replay=await finishGoogleSignIn(callback(env,s),env,{keys,fetch:()=>{throw new Error('Must not contact Google');}});
  assert.match(replay.headers.get('location'),/invalid_state/);assert.equal(calls,1);
  const wrongLogout=await endSession(new Request(`${env.APP_URL}/auth/logout`,{method:'POST',headers:{origin:'https://evil.test',cookie:sessionCookie}}),env);
  assert.equal(wrongLogout.status,403);assert.ok(await currentReader(sessionCookie,env));
  const logout=await endSession(new Request(`${env.APP_URL}/auth/logout`,{method:'POST',headers:{origin:env.APP_URL,cookie:sessionCookie}}),env);
  assert.equal(logout.status,303);assert.equal(await currentReader(sessionCookie,env),null);
});
test('missing, mismatched and expired browser state never establishes a session',async()=>{
  const {env,sqlite}=setup();const s=await begin(env);
  for(const cookieHeader of ['',`__Host-growthdosage_oauth=${randomToken()}`]) {
    const result=await finishGoogleSignIn(new Request(`${env.APP_URL}/auth/google/callback?state=${s.state}&code=x`,{headers:{cookie:cookieHeader}}),env);
    assert.match(result.headers.get('location'),/invalid_state/);
  }
  sqlite.prepare('UPDATE oauth_attempts SET expires_at=0').run();
  assert.match((await finishGoogleSignIn(callback(env,s),env)).headers.get('location'),/invalid_state/);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM sessions').get().n,0);
});
test('wrong audience, issuer, nonce, unverified email, expired or modified JWT are rejected',async()=>{
  for(const overrides of [{aud:'attacker-client'},{iss:'https://evil.test'},{nonce:'wrong'},{email_verified:false},{exp:1}])
    await assert.rejects(verifyGoogleIdentity(await idToken('nonce',overrides),'test-client','nonce',keys));
  const valid=await idToken('nonce');
  const parts=valid.split('.');parts[1]=Buffer.from(JSON.stringify({sub:'attacker',email:'alice@example.test'})).toString('base64url');
  await assert.rejects(verifyGoogleIdentity(parts.join('.'),'test-client','nonce',keys));
});
test('cancelled login and missing configuration show safe errors without creating accounts',async()=>{
  const {env,sqlite}=setup();const s=await begin(env);
  const response=await finishGoogleSignIn(callback(env,s,'error=access_denied'),env);
  assert.match(response.headers.get('location'),/cancelled/);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM google_accounts').get().n,0);
  const missing=await startGoogleSignIn(new Request(`${env.APP_URL}/auth/google`),{...env,GOOGLE_CLIENT_SECRET:undefined});
  assert.match(missing.headers.get('location'),/not_configured/);
});
test('unknown, duplicate, forged and expired session cookies fail closed',async()=>{
  const {env,sqlite}=setup();const token=randomToken();const value=`__Host-growthdosage_session=${token}`;
  assert.equal(await currentReader(value,env),null);
  sqlite.prepare('INSERT INTO readers VALUES (?,?)').run('google:alice',Date.now());
  sqlite.prepare('INSERT INTO google_accounts VALUES (?,?,?)').run('google:alice','alice@example.test','Alice');
  sqlite.prepare('INSERT INTO sessions VALUES (?,?,?)').run(await tokenHash(token),'google:alice',Date.now()+60000);
  assert.ok(await currentReader(value,env));
  assert.equal(await currentReader(`${value}; ${value}`,env),null);
  sqlite.prepare('UPDATE sessions SET expires_at=0').run();
  assert.equal(await currentReader(value,env),null);
  assert.match(authCookie(env,'session',token,60),/^__Host-.*; Secure$/);
  assert.doesNotMatch(authCookie({...env,APP_URL:'http://127.0.0.1:8787'},'session',token,60),/__Host-|Secure/);
});

async function rememberedSession(fixture,expiresAt=Date.now()+30*24*60*60*1000) {
  const {sqlite}=fixture;
  const token=randomToken();
  sqlite.prepare('INSERT INTO readers (user_id,created_at) VALUES (?,?)').run('google:alice',Date.now());
  sqlite.prepare('INSERT INTO google_accounts (user_id,email,display_name) VALUES (?,?,?)').run('google:alice','alice@example.test','Alice');
  sqlite.prepare('INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)').run(await tokenHash(token),'google:alice',expiresAt);
  return {token,cookie:`__Host-growthdosage_session=${token}`};
}
function renewalRequest(env,sessionCookie,{method='POST',origin=env.APP_URL,url=`${env.APP_URL}/auth/session`,fetchSite='same-origin'}={}) {
  const headers=new Headers({cookie:sessionCookie,'sec-fetch-site':fetchSite});
  if(origin!==null)headers.set('origin',origin);
  return new Request(url,{method,headers});
}
test('remembered sessions renew for 90 days without replacing tokens or reading progress',async()=>{
  const fixture=setup();const {env,sqlite}=fixture;
  const session=await rememberedSession(fixture);
  sqlite.prepare('INSERT INTO progress (user_id,assignment_id,checked,revision,updated_at) VALUES (?,?,?,?,?)').run('google:alice',0,1,7,123456);
  const previousProgress={...sqlite.prepare('SELECT * FROM progress').get()};
  const before=Date.now();
  const response=await renewSession(renewalRequest(env,session.cookie),env);
  const after=Date.now();
  assert.equal(response.status,200);assert.deepEqual(await response.json(),{renewed:true});
  assert.equal(cookie(response,'session'),session.cookie);
  assert.match(response.headers.get('set-cookie'),new RegExp(`; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}; Secure$`));
  assert.equal(response.headers.get('cache-control'),'private, no-store');
  assert.equal(response.headers.get('vary'),'Cookie');
  const row=sqlite.prepare('SELECT * FROM sessions').get();
  assert.equal(row.token_hash,await tokenHash(session.token));
  assert.ok(row.expires_at>=before+SESSION_TTL_SECONDS*1000 && row.expires_at<=after+SESSION_TTL_SECONDS*1000);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM sessions').get().n,1);
  assert.deepEqual({...sqlite.prepare('SELECT * FROM progress').get()},previousProgress);
  assert.equal((await currentReader(session.cookie,env)).userId,'google:alice');
});
test('recent remembered sessions do not rewrite expiry or emit redundant cookies',async()=>{
  const fixture=setup();const {env,sqlite}=fixture;
  const expiry=Date.now()+(SESSION_TTL_SECONDS-3600)*1000;
  const session=await rememberedSession(fixture,expiry);
  const response=await renewSession(renewalRequest(env,session.cookie),env);
  assert.equal(response.status,200);assert.deepEqual(await response.json(),{renewed:false});
  assert.equal(response.headers.get('set-cookie'),null);
  assert.equal(sqlite.prepare('SELECT expires_at FROM sessions').get().expires_at,expiry);
});
test('concurrent tabs renew a due session only once',async()=>{
  const fixture=setup();const {env,sqlite}=fixture;
  const session=await rememberedSession(fixture);
  const responses=await Promise.all([renewSession(renewalRequest(env,session.cookie),env),renewSession(renewalRequest(env,session.cookie),env)]);
  assert.ok(responses.every(r=>r.status===200));
  const bodies=await Promise.all(responses.map(r=>r.json()));
  assert.equal(bodies.filter(b=>b.renewed).length,1);
  assert.equal(responses.filter(r=>r.headers.has('set-cookie')).length,1);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM sessions').get().n,1);
});
test('renewal rejects missing, unknown, duplicate, expired and revoked sessions',async()=>{
  const fixture=setup();const {env,sqlite}=fixture;
  const session=await rememberedSession(fixture);
  for(const value of ['',`__Host-growthdosage_session=${randomToken()}`,`${session.cookie}; ${session.cookie}`,'__Host-growthdosage_session=invalid']) {
    const response=await renewSession(renewalRequest(env,value),env);
    assert.equal(response.status,401);assert.equal(response.headers.get('set-cookie'),null);
  }
  sqlite.prepare('UPDATE sessions SET expires_at=0').run();
  assert.equal((await renewSession(renewalRequest(env,session.cookie),env)).status,401);
  sqlite.prepare('DELETE FROM sessions').run();
  assert.equal((await renewSession(renewalRequest(env,session.cookie),env)).status,401);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM sessions').get().n,0);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM google_accounts').get().n,1);
});
test('renewal requires a same-origin POST and refuses cross-site or missing-origin requests',async()=>{
  const fixture=setup();const {env,sqlite}=fixture;
  const session=await rememberedSession(fixture);
  const expiry=sqlite.prepare('SELECT expires_at FROM sessions').get().expires_at;
  for(const [options,status] of [[{method:'GET'},405],[{origin:null},403],[{origin:'https://other.test'},403],[{url:'https://other.test/auth/session'},403],[{fetchSite:'cross-site'},403]]) {
    const response=await renewSession(renewalRequest(env,session.cookie,options),env);
    assert.equal(response.status,status);assert.equal(response.headers.get('set-cookie'),null);
    if(status===405)assert.equal(response.headers.get('allow'),'POST');
  }
  assert.equal(sqlite.prepare('SELECT expires_at FROM sessions').get().expires_at,expiry);
});
test('renewal never restores access revoked, expired or removed between lookup and update',async()=>{
  for(const mutation of ['DELETE FROM sessions','UPDATE sessions SET expires_at=0','DELETE FROM google_accounts']) {
    const fixture=setup();const {env,sqlite}=fixture;
    const session=await rememberedSession(fixture);
    const prepare=env.DB.prepare;
    let intercepted=false;
    env.DB.prepare=sql=>{
      const statement=prepare(sql);
      if(sql.startsWith('SELECT s.expires_at')) {
        const first=statement.first;
        statement.first=async()=>{
          const row=await first();
          if(!intercepted){intercepted=true;sqlite.exec(mutation);}
          return row;
        };
      }
      return statement;
    };
    const response=await renewSession(renewalRequest(env,session.cookie),env);
    assert.equal(response.status,401,mutation);assert.equal(response.headers.get('set-cookie'),null,mutation);
    assert.equal(await currentReader(session.cookie,env),null,mutation);
  }
});
test('sign-out invalidates a renewed session without removing the reader account',async()=>{
  const fixture=setup();const {env,sqlite}=fixture;
  const session=await rememberedSession(fixture);
  const renewed=await renewSession(renewalRequest(env,session.cookie),env);
  assert.equal(renewed.status,200);
  const response=await endSession(new Request(`${env.APP_URL}/auth/logout`,{method:'POST',headers:{origin:env.APP_URL,cookie:cookie(renewed,'session')}}),env);
  assert.equal(response.status,303);assert.equal(response.headers.get('location'),`${env.APP_URL}/`);
  assert.match(response.headers.get('set-cookie'),/Max-Age=0/);
  assert.equal(await currentReader(session.cookie,env),null);
  assert.equal((await renewSession(renewalRequest(env,session.cookie),env)).status,401);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM google_accounts').get().n,1);
});
test('renewal failures do not issue cookies or disclose server errors',async()=>{
  const fixture=setup();const {env}=fixture;
  const session=await rememberedSession(fixture);
  for(const DB of [undefined,{prepare(){throw new Error('Internal database failure');}}]) {
    const response=await renewSession(renewalRequest(env,session.cookie),{...env,DB});
    assert.equal(response.status,503);assert.equal(response.headers.get('set-cookie'),null);
    assert.deepEqual(await response.json(),{error:'Session renewal is temporarily unavailable.'});
  }
});
