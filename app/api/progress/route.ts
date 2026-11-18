import { getRuntimeEnv } from '@/lib/runtime-env';
import { getReader } from '../../auth';
export const dynamic = 'force-dynamic';
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store', 'Vary': 'Cookie' } });
export async function GET() {
  const user = await getReader();
  if (!user) return json({ error: 'Please sign in to load your progress.' }, 401);
  try {
    const db = getRuntimeEnv().DB!;
    await db.prepare('INSERT OR IGNORE INTO readers (user_id, created_at) VALUES (?, ?)').bind(user.userId, Date.now()).run();
    const { results } = await db.prepare('SELECT assignment_id, checked, revision FROM progress WHERE user_id = ?').bind(user.userId).all<{ assignment_id: number; checked: number; revision: number }>();
    return json({ userId: user.userId, progress: Object.fromEntries(results.map(r => [r.assignment_id, { checked: Boolean(r.checked), revision: r.revision }])) });
  } catch (error) { console.error('Progress read failed', error); return json({ error: 'Your progress could not be loaded. Please retry.' }, 503); }
}
export async function PUT(request: Request) {
  const user = await getReader();
  if (!user) return json({ error: 'Your session expired. Sign in again to save.' }, 401);
  if (request.headers.get('origin') !== new URL(request.url).origin || !request.headers.get('content-type')?.startsWith('application/json'))
    return json({ error: 'Invalid request origin.' }, 403);
  let body;
  try { body = await request.json() as Record<string, unknown>; } catch { return json({ error: 'Invalid JSON.' }, 400); }
  if (!body || body.userId !== user.userId) return json({ error: 'Account changed. Reload to continue with this account.' }, 409);
  const { id, checked, revision } = body;
  if (!Number.isInteger(id) || Number(id) < 0 || Number(id) >= 1800 || typeof checked !== 'boolean' || !Number.isSafeInteger(revision) || Number(revision) < 0)
    return json({ error: 'Invalid chapter update.' }, 400);
  try {
    const db = getRuntimeEnv().DB!;
    const [, write, read] = await db.batch([
      db.prepare('INSERT OR IGNORE INTO readers (user_id, created_at) VALUES (?, ?)').bind(user.userId, Date.now()),
      db.prepare('INSERT INTO progress (user_id, assignment_id, checked, revision, updated_at) SELECT ?, ?, ?, 1, ? WHERE ? = 0 OR EXISTS (SELECT 1 FROM progress WHERE user_id = ? AND assignment_id = ?) ON CONFLICT(user_id, assignment_id) DO UPDATE SET checked = excluded.checked, revision = progress.revision + 1, updated_at = excluded.updated_at WHERE progress.revision = ?').bind(user.userId, id, checked ? 1 : 0, Date.now(), revision, user.userId, id, revision),
      db.prepare('SELECT checked, revision FROM progress WHERE user_id = ? AND assignment_id = ?').bind(user.userId, id),
    ]);
    const row = read.results[0] as { checked: number; revision: number } | undefined;
    if (!row) return json({ error: 'Chapter changed on another device. Reload your progress.' }, 409);
    const value = { checked: Boolean(row.checked), revision: row.revision };
    if (write.meta.changes === 0 && value.checked !== checked)
      return json({ error: 'This chapter changed on another device. The latest saved value has been restored.', value }, 409);
    return json({ userId: user.userId, value });
  } catch (error) { console.error('Progress write failed', error); return json({ error: 'Could not sync. Your change is kept on this device for retry.' }, 503); }
}
