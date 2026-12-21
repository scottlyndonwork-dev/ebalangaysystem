import { manilaDateKey } from '@ebalangay/shared';
import type { Metadata } from 'next';
import { DailyReport } from '@/components/inventory/daily-report';
import { InventoryFrame } from '@/components/inventory/inventory-frame';
import { NoAccess } from '@/components/no-access';
import { STOCK_ROWS_PER_PAGE } from '@/lib/inventory';
import { getT } from '@/lib/locale';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:inventory.tabs.report') };
}

export default async function StockReportPage({
  params,
}: PageProps<'/s/[storeId]/inventory/report'>) {
  const { storeId } = await params;
  const store = await getStoreFor(storeId, 'inventory');
  if (!store) return <NoAccess />;
  const today = await load((api) => api.inventory.report(storeId, { limit: STOCK_ROWS_PER_PAGE }));
  return (
    <InventoryFrame storeId={storeId} tab="report">
      <DailyReport
        storeId={storeId}
        firstDay={manilaDateKey(store.profile.createdAt)}
        initial={today}
      />
    </InventoryFrame>
  );
}
