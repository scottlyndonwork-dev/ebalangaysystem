import { redirect } from 'next/navigation';

export default async function StoreIndex({ params }: PageProps<'/s/[storeId]'>) {
  redirect(`/s/${encodeURIComponent((await params).storeId)}/dashboard`);
}
