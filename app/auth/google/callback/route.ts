import { env } from 'cloudflare:workers';
import { finishGoogleSignIn } from '../../../../lib/google-auth';
export const dynamic = 'force-dynamic';
export function GET(request: Request) { return finishGoogleSignIn(request,env); }
