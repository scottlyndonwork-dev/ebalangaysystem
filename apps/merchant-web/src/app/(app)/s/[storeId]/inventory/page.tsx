import type { Metadata } from 'next';
import { InventoryFrame } from '@/components/inventory/inventory-frame';
import { StockTable } from '@/components/inventory/stock-table';
import { NoAccess } from '@/components/no-access';
import { STOCK_ROWS_PER_PAGE } from '@/lib/inventory';
import { getT } from '@/lib/locale';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:nav.inventory') };
}

export default async function InventoryPage({ params }: PageProps<'/s/[storeId]/inventory'>) {
  const { storeId } = await params;
  if (!(await getStoreFor(storeId, 'inventory'))) return <NoAccess />;
  const items = await load((api) => api.inventory.list(storeId, { limit: STOCK_ROWS_PER_PAGE }));
  return (
    <InventoryFrame storeId={storeId} tab="levels">
      <StockTable storeId={storeId} initial={items} />
    </InventoryFrame>
  );
}
