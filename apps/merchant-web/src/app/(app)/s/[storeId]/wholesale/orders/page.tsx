import type { Metadata } from 'next';
import { NoAccess } from '@/components/no-access';
import { WholesaleFrame } from '@/components/wholesale/wholesale-frame';
import { WholesaleOrders } from '@/components/wholesale/wholesale-orders';
import { getLocale, getT } from '@/lib/locale';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';
import { WHOLESALE_ROWS_PER_PAGE, wholesaleTabs } from '@/lib/wholesale';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:nav.wholesale') };
}

export default async function WholesaleOrdersPage({
  params,
}: PageProps<'/s/[storeId]/wholesale/orders'>) {
  const { storeId } = await params;
  const store = await getStoreFor(storeId, 'wholesale');
  const tabs = wholesaleTabs(store?.access.permissions ?? []);
  if (!tabs.includes('orders')) return <NoAccess />;
  const [locale, orders] = await Promise.all([
    getLocale(),
    load((api) =>
      api.merchantOrders.list(storeId, { type: 'wholesale', limit: WHOLESALE_ROWS_PER_PAGE }),
    ),
  ]);
  return (
    <WholesaleFrame storeId={storeId} tabs={tabs} tab="orders">
      <WholesaleOrders storeId={storeId} initial={orders} locale={locale} />
    </WholesaleFrame>
  );
}
