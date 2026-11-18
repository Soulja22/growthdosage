import { getRuntimeEnv } from '@/lib/runtime-env';
import { finishGoogleSignIn } from '../../../../lib/google-auth';
export const dynamic = 'force-dynamic';
export function GET(request: Request) { return finishGoogleSignIn(request,getRuntimeEnv()); }
