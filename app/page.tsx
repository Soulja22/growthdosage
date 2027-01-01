import { redirect } from 'next/navigation';
import { getReader, isGoogleReady } from './auth';
import Welcome from './welcome';

export const dynamic = 'force-dynamic';

export default async function Home({ searchParams }: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const user = await getReader();
  if (user) redirect('/dashboard');

  const { auth_error: authError } = await searchParams;
  return <Welcome googleReady={isGoogleReady()} authError={typeof authError === 'string' ? authError : undefined} />;
}
