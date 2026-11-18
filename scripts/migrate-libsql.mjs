import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';

const url = process.env.TURSO_DATABASE_URL;
if (!url) {
  if (!process.argv.includes('--if-configured')) throw new Error('Set TURSO_DATABASE_URL before migrating');
  console.log('Database not configured yet: building the signed-out application.');
} else {
  if (process.env.VERCEL && !/^(libsql|https):\/\//.test(url)) throw new Error('Vercel requires a remote database');
  if (!url.startsWith('file:') && !process.env.TURSO_AUTH_TOKEN) throw new Error('TURSO_AUTH_TOKEN is required');
  const client = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN });
  try {
    await migrate(drizzle(client), { migrationsFolder: './drizzle' });
    console.log('Database migrations applied.');
  } finally { client.close(); }
}
