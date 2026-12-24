import type { Metadata } from 'next';
import { NoAccess } from '@/components/no-access';
import { PlatformEvents } from '@/components/promotions/platform-events';
import { PromotionsFrame } from '@/components/promotions/promotions-frame';
import { SALES_PER_PAGE } from '@/lib/flash-sales';
import { getLocale, getT } from '@/lib/locale';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:promotions.tabs.events') };
}

export default async function EventsPage({ params }: PageProps<'/s/[storeId]/promotions/events'>) {
  const { storeId } = await params;
  if (!(await getStoreFor(storeId, 'promotions'))) return <NoAccess />;
  const [locale, initial] = await Promise.all([
    getLocale(),
    load((api) => api.flashSales.list(storeId, { scope: 'platform', limit: SALES_PER_PAGE })),
  ]);
  return (
    <PromotionsFrame storeId={storeId} tab="events">
      <PlatformEvents storeId={storeId} locale={locale} initial={initial} />
    </PromotionsFrame>
  );
}
