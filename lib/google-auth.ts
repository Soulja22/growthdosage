import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { Database } from './database';

export type AuthEnv = {
  DB?: Database; APP_URL?: string; GOOGLE_CLIENT_ID?: string; GOOGLE_CLIENT_SECRET?: string;
};
export type Reader = { userId: string; email: string; displayName: string };
const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
export const SESSION_TTL_SECONDS = 90 * 24 * 60 * 60;
const SESSION_RENEW_INTERVAL_SECONDS = 24 * 60 * 60;
const encoder = new TextEncoder();
const noCache = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' };
export function appOrigin(env: AuthEnv): string {
  const url = new URL(env.APP_URL ?? 'https://my-bible-journey.property-wea-9026.chatgpt.site');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname))) throw new Error('Invalid application URL');
  return url.origin;
}
export function authConfigured(env: AuthEnv): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.DB);
}
function cookieName(env: AuthEnv, kind: 'session' | 'oauth') {
  return `${appOrigin(env).startsWith('https:') ? '__Host-' : ''}growthdosage_${kind}`;
}
export function authCookie(env: AuthEnv, kind: 'session' | 'oauth', token: string, seconds: number): string {
  return `${cookieName(env,kind)}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${appOrigin(env).startsWith('https:') ? '; Secure' : ''}`;
}
function cookieValue(header: string, name: string): string | null {
  const matches = header.split(';').map(v => v.trim()).filter(v => v.startsWith(`${name}=`));
  if (matches.length !== 1) return null;
  const value = matches[0].slice(name.length + 1);
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}
export function randomToken(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}
function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
export async function tokenHash(value: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value))));
}
function redirect(env: AuthEnv, path: string, cookies: string[] = []): Response {
  const headers = new Headers({ ...noCache, Location: `${appOrigin(env)}${path}` });
  for (const cookie of cookies) headers.append('Set-Cookie',cookie);
  return new Response(null,{status:303,headers});
}

export async function currentReader(cookieHeader: string, env: AuthEnv): Promise<Reader | null> {
  const token = cookieValue(cookieHeader,cookieName(env,'session'));
  if (!token || !env.DB) return null;
  return env.DB.prepare('SELECT s.user_id AS userId, a.email, a.display_name AS displayName FROM sessions s JOIN google_accounts a ON a.user_id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?')
    .bind(await tokenHash(token),Date.now()).first<Reader>();
}

// A remembered session is renewed by the signed-in page, at most once a day.
// Keep the existing opaque token so open tabs and pending reading saves remain valid.
export async function renewSession(request: Request, env: AuthEnv): Promise<Response> {
  const json = (body: unknown, status = 200, extraHeaders: Record<string,string> = {}) =>
    Response.json(body,{status,headers:{...noCache,Vary:'Cookie',...extraHeaders}});
  if (request.method !== 'POST') return json({error:'Use POST to renew your session.'},405,{Allow:'POST'});
  const origin = appOrigin(env);
  if (request.headers.get('origin') !== origin || new URL(request.url).origin !== origin || request.headers.get('sec-fetch-site') === 'cross-site')
    return json({error:'Invalid request origin.'},403);
  const token = cookieValue(request.headers.get('cookie') ?? '',cookieName(env,'session'));
  if (!token) return json({error:'Please sign in to continue.'},401);
  if (!env.DB) return json({error:'Session renewal is temporarily unavailable.'},503);
  try {
    const hash = await tokenHash(token);
    const readSession = (now: number) => env.DB!.prepare('SELECT s.expires_at AS expiresAt FROM sessions s JOIN google_accounts a ON a.user_id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?')
      .bind(hash,now).first<{expiresAt:number}>();
    const now = Date.now();
    const session = await readSession(now);
    if (!session) return json({error:'Please sign in to continue.'},401);
    if (session.expiresAt > now + (SESSION_TTL_SECONDS - SESSION_RENEW_INTERVAL_SECONDS)*1000)
      return json({renewed:false});

    const renewedAt = Date.now();
    // Recheck validity in the write itself: logout, expiry, or account removal
    // between the read and write must never recreate access.
    const updated = await env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ? AND expires_at > ? AND expires_at <= ? AND EXISTS (SELECT 1 FROM google_accounts a WHERE a.user_id = sessions.user_id) RETURNING expires_at AS expiresAt')
      .bind(renewedAt + SESSION_TTL_SECONDS*1000,hash,renewedAt,renewedAt + (SESSION_TTL_SECONDS - SESSION_RENEW_INTERVAL_SECONDS)*1000).first<{expiresAt:number}>();
    if (!updated) {
      // A concurrent tab may have renewed first. A revoked/expired session
      // instead returns 401 and never receives a replacement cookie.
      return await readSession(Date.now()) ? json({renewed:false}) : json({error:'Please sign in to continue.'},401);
    }
    return json({renewed:true},200,{'Set-Cookie':authCookie(env,'session',token,SESSION_TTL_SECONDS)});
  } catch {
    return json({error:'Session renewal is temporarily unavailable.'},503);
  }
}

export async function startGoogleSignIn(request: Request, env: AuthEnv): Promise<Response> {
  if (!authConfigured(env)) return redirect(env,'/?auth_error=not_configured');
  if (new URL(request.url).origin !== appOrigin(env) || request.headers.get('sec-fetch-site') === 'cross-site')
    return new Response('Open growthdosage to sign in.',{status:403,headers:noCache});
  const state = randomToken(), browser = randomToken(), verifier = randomToken(), nonce = randomToken();
  try {
    await env.DB!.batch([
      env.DB!.prepare('DELETE FROM oauth_attempts WHERE state_hash IN (SELECT state_hash FROM oauth_attempts WHERE expires_at <= ? LIMIT 100)').bind(Date.now()),
      env.DB!.prepare('INSERT INTO oauth_attempts (state_hash, browser_hash, verifier, nonce, expires_at) VALUES (?, ?, ?, ?, ?)')
        .bind(await tokenHash(state),await tokenHash(browser),verifier,nonce,Date.now()+600000),
    ]);
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID!,redirect_uri:`${appOrigin(env)}/auth/google/callback`,
      response_type:'code',scope:'openid email profile',state,nonce,code_challenge:await tokenHash(verifier),code_challenge_method:'S256',prompt:'select_account'}).toString();
    return new Response(null,{status:302,headers:{...noCache,Location:url.toString(),'Set-Cookie':authCookie(env,'oauth',browser,600)}});
  } catch { return redirect(env,'/?auth_error=unavailable'); }
}

export async function verifyGoogleIdentity(idToken: string, clientId: string, nonce: string, keys: JWTVerifyGetKey = googleKeys) {
  const {payload} = await jwtVerify(idToken,keys,{issuer:['https://accounts.google.com','accounts.google.com'],audience:clientId,
    algorithms:['RS256'],requiredClaims:['exp','iat','sub','nonce','email','email_verified'],maxTokenAge:'10 minutes',clockTolerance:5});
  if (payload.nonce !== nonce || (payload.azp && payload.azp !== clientId) || payload.email_verified !== true ||
      typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 255 || typeof payload.email !== 'string' || payload.email.length > 320)
    throw new Error('Invalid Google identity');
  return {userId:`google:${payload.sub}`,email:payload.email,displayName:typeof payload.name === 'string' ? payload.name.slice(0,150) : payload.email};
}

// Dependency parameters are for isolated tests; routes always use Google's real endpoints and keys.
export async function finishGoogleSignIn(request: Request, env: AuthEnv, dependencies: { fetch?: typeof fetch; keys?: JWTVerifyGetKey } = {}): Promise<Response> {
  const clearAttempt = authCookie(env,'oauth','',0);
  const fail = (reason: string) => redirect(env,`/?auth_error=${reason}`,[clearAttempt]);
  if (!authConfigured(env)) return fail('not_configured');
  const url = new URL(request.url);
  const state = url.searchParams.get('state');
  const browser = cookieValue(request.headers.get('cookie') ?? '',cookieName(env,'oauth'));
  if (!state || !/^[A-Za-z0-9_-]{43}$/.test(state) || !browser || url.origin !== appOrigin(env)) return fail('invalid_state');
  try {
    // Single-use and browser-bound; a replay cannot exchange a code or establish a session.
    const attempt = await env.DB!.prepare('DELETE FROM oauth_attempts WHERE state_hash = ? AND browser_hash = ? AND expires_at > ? RETURNING verifier, nonce')
      .bind(await tokenHash(state),await tokenHash(browser),Date.now()).first<{verifier:string;nonce:string}>();
    if (!attempt) return fail('invalid_state');
    if (url.searchParams.has('error')) return fail('cancelled');
    const code = url.searchParams.get('code');
    if (!code || code.length > 4096) return fail('invalid_state');
    const tokenResponse = await (dependencies.fetch ?? fetch)('https://oauth2.googleapis.com/token',{
      method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},signal:AbortSignal.timeout(15000),
      body:new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID!,client_secret:env.GOOGLE_CLIENT_SECRET!,code,
        code_verifier:attempt.verifier,grant_type:'authorization_code',redirect_uri:`${appOrigin(env)}/auth/google/callback`}),
    });
    if (!tokenResponse.ok) return fail('failed');
    const tokens = await tokenResponse.json() as {id_token?:string};
    if (!tokens.id_token) return fail('failed');
    const reader = await verifyGoogleIdentity(tokens.id_token,env.GOOGLE_CLIENT_ID!,attempt.nonce,dependencies.keys);
    const session = randomToken();
    const oldSession = cookieValue(request.headers.get('cookie') ?? '',cookieName(env,'session'));
    await env.DB!.batch([
      env.DB!.prepare('INSERT OR IGNORE INTO readers (user_id, created_at) VALUES (?, ?)').bind(reader.userId,Date.now()),
      env.DB!.prepare('INSERT INTO google_accounts (user_id, email, display_name) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET email = excluded.email, display_name = excluded.display_name').bind(reader.userId,reader.email,reader.displayName),
      env.DB!.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(oldSession ? await tokenHash(oldSession) : ''),
      env.DB!.prepare('DELETE FROM sessions WHERE token_hash IN (SELECT token_hash FROM sessions WHERE expires_at <= ? LIMIT 100)').bind(Date.now()),
      env.DB!.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(await tokenHash(session),reader.userId,Date.now()+SESSION_TTL_SECONDS*1000),
    ]);
    return redirect(env,'/dashboard',[clearAttempt,authCookie(env,'session',session,SESSION_TTL_SECONDS)]);
  } catch { return fail('failed'); }
}

export async function endSession(request: Request, env: AuthEnv): Promise<Response> {
  if (request.headers.get('origin') !== appOrigin(env) || new URL(request.url).origin !== appOrigin(env))
    return new Response('Invalid request origin.',{status:403,headers:noCache});
  const token = cookieValue(request.headers.get('cookie') ?? '',cookieName(env,'session'));
  if (token && env.DB) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await tokenHash(token)).run();
  return redirect(env,'/',[authCookie(env,'session','',0),authCookie(env,'oauth','',0)]);
}
