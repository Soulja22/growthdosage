import { env } from 'cloudflare:workers';
import type { AuthEnv } from './google-auth';
export function getRuntimeEnv(): AuthEnv { return env; }
