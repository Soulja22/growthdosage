import { redirect } from 'next/navigation';
import { getReader } from '../auth';
import Journey from '../journey';
import SessionKeeper from '../session-keeper';

export const dynamic = 'force-dynamic';

export default async function Dashboard() {
  const user = await getReader();
  if (!user) redirect('/');

  return <>
    <SessionKeeper />
    <Journey key={user.userId} user={{ id: user.userId, name: user.displayName }} signOut="/auth/logout" />
  </>;
}
