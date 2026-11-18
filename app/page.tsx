import { getReader, isGoogleReady } from './auth';
import Journey from './journey';
export const dynamic = 'force-dynamic';
export default async function Home() {
  const user = await getReader();
  return <Journey user={user ? { id: user.userId, name: user.displayName } : null}
    signIn="/auth/google" signOut="/auth/logout" googleReady={isGoogleReady()} />;
}
