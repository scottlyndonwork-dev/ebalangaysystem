import { startOfManilaDay } from '@ebalangay/shared';
import type { Metadata } from 'next';
import { NoAccess } from '@/components/no-access';
import { AlertToggle } from '@/components/orders/alert-toggle';
import { OrderBoard } from '@/components/orders/order-board';
import { OrdersFrame } from '@/components/orders/orders-frame';
import { getLocale, getT } from '@/lib/locale';
import { activeBoardQuery, COMPLETED_LIMIT } from '@/lib/orders';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:nav.orders') };
}

export default async function OrdersPage({ params }: PageProps<'/s/[storeId]/orders'>) {
  const { storeId } = await params;
  const store = await getStoreFor(storeId, 'orders');
  if (!store) return <NoAccess />;
  const from = startOfManilaDay(new Date()).toISOString();
  const [locale, active, completed] = await Promise.all([
    getLocale(),
    load((api) => api.merchantOrders.list(storeId, activeBoardQuery)),
    load((api) =>
      api.merchantOrders.list(storeId, { status: ['delivered'], from, limit: COMPLETED_LIMIT }),
    ),
  ]);
  return (
    <OrdersFrame storeId={storeId} tab="board" actions={<AlertToggle />}>
      <OrderBoard
        storeId={storeId}
        locale={locale}
        initialActive={active}
        initialCompleted={completed}
        storeLocation={store.profile.location}
      />
    </OrdersFrame>
  );
}
