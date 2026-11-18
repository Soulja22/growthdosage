import { headers } from 'next/headers';
import { getRuntimeEnv } from '@/lib/runtime-env';
import { currentReader, authConfigured } from '../lib/google-auth';
export async function getReader() {
  return currentReader((await headers()).get('cookie') ?? '', getRuntimeEnv());
}
export function isGoogleReady() { return authConfigured(getRuntimeEnv()); }
