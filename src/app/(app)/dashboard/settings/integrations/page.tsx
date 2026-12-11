import { redirect } from 'next/navigation';

export default async function IntegrationsRedirect({
  searchParams,
}: {
  searchParams: Promise<{ gmail?: string | string[] }>;
}) {
  const { gmail } = await searchParams;
  const params = new URLSearchParams({ integrations: 'open' });
  if (gmail === 'connected' || gmail === 'error') params.set('gmail', gmail);
  redirect(`/dashboard?${params}`);
}
