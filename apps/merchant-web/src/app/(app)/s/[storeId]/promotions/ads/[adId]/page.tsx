import { idSchema } from '@ebalangay/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { NoAccess } from '@/components/no-access';
import { AdDetail } from '@/components/promotions/ad-detail';
import { PromotionsFrame } from '@/components/promotions/promotions-frame';
import { getLocale, getT } from '@/lib/locale';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:promotions.tabs.ads') };
}

export default async function AdPage({
  params,
  searchParams,
}: PageProps<'/s/[storeId]/promotions/ads/[adId]'>) {
  const { storeId, adId } = await params;
  if (!(await getStoreFor(storeId, 'promotions'))) return <NoAccess />;
  if (!idSchema.safeParse(adId).success) notFound();
  const [locale, options, ad, query] = await Promise.all([
    getLocale(),
    load((api) => api.adCampaigns.options(storeId)),
    load((api) => api.adCampaigns.get(storeId, adId)),
    searchParams,
  ]);
  const saved = query.saved === 'created' || query.saved === 'updated' ? query.saved : null;
  return (
    <PromotionsFrame storeId={storeId} tab="ads">
      <AdDetail storeId={storeId} locale={locale} options={options} initial={ad} saved={saved} />
    </PromotionsFrame>
  );
}
