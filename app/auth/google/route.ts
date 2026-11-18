import { env } from 'cloudflare:workers';
import { startGoogleSignIn } from '../../../lib/google-auth';
export const dynamic = 'force-dynamic';
export function GET(request: Request) { return startGoogleSignIn(request,env); }
