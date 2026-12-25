import type { Metadata } from 'next';
import { NoAccess } from '@/components/no-access';
import { AdsTable } from '@/components/promotions/ads-table';
import { PromotionsFrame } from '@/components/promotions/promotions-frame';
import { ADS_PER_PAGE } from '@/lib/ads';
import { getLocale, getT } from '@/lib/locale';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:promotions.tabs.ads') };
}

export default async function AdsPage({ params }: PageProps<'/s/[storeId]/promotions/ads'>) {
  const { storeId } = await params;
  if (!(await getStoreFor(storeId, 'promotions'))) return <NoAccess />;
  const [locale, options, initial] = await Promise.all([
    getLocale(),
    load((api) => api.adCampaigns.options(storeId)),
    load((api) => api.adCampaigns.list(storeId, { limit: ADS_PER_PAGE })),
  ]);
  return (
    <PromotionsFrame storeId={storeId} tab="ads">
      <AdsTable storeId={storeId} locale={locale} options={options} initial={initial} />
    </PromotionsFrame>
  );
}
