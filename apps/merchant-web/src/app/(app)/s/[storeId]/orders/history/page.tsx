import type { Metadata } from 'next';
import { NoAccess } from '@/components/no-access';
import { OrderHistory } from '@/components/orders/order-history';
import { OrdersFrame } from '@/components/orders/orders-frame';
import { getLocale, getT } from '@/lib/locale';
import { defaultHistoryDays, HISTORY_ROWS_PER_PAGE, historyRange } from '@/lib/orders';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:orders.tabs.history') };
}

export default async function OrderHistoryPage({
  params,
}: PageProps<'/s/[storeId]/orders/history'>) {
  const { storeId } = await params;
  const store = await getStoreFor(storeId, 'orders');
  if (!store) return <NoAccess />;
  const days = defaultHistoryDays();
  const [locale, initial] = await Promise.all([
    getLocale(),
    load((api) =>
      api.merchantOrders.list(storeId, {
        ...historyRange(days.from, days.to),
        limit: HISTORY_ROWS_PER_PAGE,
      }),
    ),
  ]);
  return (
    <OrdersFrame storeId={storeId} tab="history">
      <OrderHistory
        storeId={storeId}
        locale={locale}
        initial={initial}
        initialDays={days}
        storeLocation={store.profile.location}
      />
    </OrdersFrame>
  );
}
