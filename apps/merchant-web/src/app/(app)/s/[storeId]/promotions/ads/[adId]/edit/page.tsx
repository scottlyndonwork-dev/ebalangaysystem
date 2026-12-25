import { idSchema } from '@ebalangay/shared';
import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { NoAccess } from '@/components/no-access';
import { AdEditor } from '@/components/promotions/ad-editor';
import { PromotionsFrame } from '@/components/promotions/promotions-frame';
import { isOver } from '@/lib/ads';
import { getT } from '@/lib/locale';
import { adPath } from '@/lib/promotions';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:promotions.ads.edit') };
}

export default async function EditAdPage({
  params,
}: PageProps<'/s/[storeId]/promotions/ads/[adId]/edit'>) {
  const { storeId, adId } = await params;
  if (!(await getStoreFor(storeId, 'promotions'))) return <NoAccess />;
  if (!idSchema.safeParse(adId).success) notFound();
  const [options, ad] = await Promise.all([
    load((api) => api.adCampaigns.options(storeId)),
    load((api) => api.adCampaigns.get(storeId, adId)),
  ]);
  // An ad that is over cannot change: show its page instead.
  if (isOver(ad.status)) redirect(adPath(storeId, ad.id));
  return (
    <PromotionsFrame storeId={storeId} tab="ads">
      <AdEditor storeId={storeId} options={options} ad={ad} />
    </PromotionsFrame>
  );
}
