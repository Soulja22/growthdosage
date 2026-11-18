import { env } from 'cloudflare:workers';
import { endSession } from '../../../lib/google-auth';
export const dynamic = 'force-dynamic';
export function POST(request: Request) { return endSession(request,env); }
