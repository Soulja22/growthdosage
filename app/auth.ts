import { headers } from 'next/headers';
import { env } from 'cloudflare:workers';
import { currentReader, authConfigured } from '../lib/google-auth';
export async function getReader() {
  return currentReader((await headers()).get('cookie') ?? '', env);
}
export function isGoogleReady() { return authConfigured(env); }
