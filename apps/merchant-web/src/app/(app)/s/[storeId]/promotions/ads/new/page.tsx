import type { Metadata } from 'next';
import { NoAccess } from '@/components/no-access';
import { AdEditor } from '@/components/promotions/ad-editor';
import { PromotionsFrame } from '@/components/promotions/promotions-frame';
import { getT } from '@/lib/locale';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:promotions.ads.form.titleNew') };
}

export default async function NewAdPage({ params }: PageProps<'/s/[storeId]/promotions/ads/new'>) {
  const { storeId } = await params;
  if (!(await getStoreFor(storeId, 'promotions'))) return <NoAccess />;
  const options = await load((api) => api.adCampaigns.options(storeId));
  return (
    <PromotionsFrame storeId={storeId} tab="ads">
      <AdEditor storeId={storeId} options={options} />
    </PromotionsFrame>
  );
}
