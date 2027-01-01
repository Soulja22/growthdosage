import { getRuntimeEnv } from '@/lib/runtime-env';
import { renewSession } from '../../../lib/google-auth';

export const dynamic = 'force-dynamic';

export function POST(request: Request) {
  return renewSession(request,getRuntimeEnv());
}
