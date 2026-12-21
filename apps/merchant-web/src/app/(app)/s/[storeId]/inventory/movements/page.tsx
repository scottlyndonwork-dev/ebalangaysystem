import { idSchema } from '@ebalangay/shared';
import type { Metadata } from 'next';
import { InventoryFrame } from '@/components/inventory/inventory-frame';
import { MovementsTable } from '@/components/inventory/movements-table';
import { NoAccess } from '@/components/no-access';
import { STOCK_ROWS_PER_PAGE } from '@/lib/inventory';
import { getLocale, getT } from '@/lib/locale';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:inventory.tabs.movements') };
}

export default async function StockMovementsPage({
  params,
  searchParams,
}: PageProps<'/s/[storeId]/inventory/movements'>) {
  const [{ storeId }, { product }] = await Promise.all([params, searchParams]);
  if (!(await getStoreFor(storeId, 'inventory'))) return <NoAccess />;
  const productId = idSchema.safeParse(product).data ?? null;
  const [locale, movements] = await Promise.all([
    getLocale(),
    load((api) =>
      api.inventory.movements(storeId, {
        limit: STOCK_ROWS_PER_PAGE,
        ...(productId ? { productId } : {}),
      }),
    ),
  ]);
  return (
    <InventoryFrame storeId={storeId} tab="movements">
      <MovementsTable
        key={productId}
        storeId={storeId}
        productId={productId}
        initial={movements}
        locale={locale}
      />
    </InventoryFrame>
  );
}
