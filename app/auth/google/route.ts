import { getRuntimeEnv } from '@/lib/runtime-env';
import { startGoogleSignIn } from '../../../lib/google-auth';
export const dynamic = 'force-dynamic';
export function GET(request: Request) { return startGoogleSignIn(request,getRuntimeEnv()); }
