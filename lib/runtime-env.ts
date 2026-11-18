import { createClient } from '@libsql/client';
import { createClient as createRemoteClient } from '@libsql/client/web';
import { libsqlDatabase } from './libsql-database';
import type { AuthEnv } from './google-auth';

let database: AuthEnv['DB'];
export function getRuntimeEnv(): AuthEnv {
  const url = process.env.TURSO_DATABASE_URL;
  const token = process.env.TURSO_AUTH_TOKEN;
  // No connection or credentials are required to build or show the signed-out page.
  if (!database && url && (token || (!process.env.VERCEL && url.startsWith('file:')))) {
    if (process.env.VERCEL && !/^(libsql|https):\/\//.test(url)) {
      throw new Error('Vercel requires a remote libSQL database; local files are not persistent');
    }
    const connect = url.startsWith('file:') ? createClient : createRemoteClient;
    database = libsqlDatabase(connect({ url, authToken: token }));
  }
  return {
    DB: database,
    APP_URL: process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:3000'),
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
  };
}
