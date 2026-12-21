import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { NoAccess } from '@/components/no-access';
import { WholesaleFrame } from '@/components/wholesale/wholesale-frame';
import { WholesaleProducts } from '@/components/wholesale/wholesale-products';
import { getT } from '@/lib/locale';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';
import { WHOLESALE_ROWS_PER_PAGE, wholesalePath, wholesaleTabs } from '@/lib/wholesale';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:nav.wholesale') };
}

export default async function WholesalePage({ params }: PageProps<'/s/[storeId]/wholesale'>) {
  const { storeId } = await params;
  const store = await getStoreFor(storeId, 'wholesale');
  if (!store) return <NoAccess />;
  const tabs = wholesaleTabs(store.access.permissions);
  // The menu links here for everyone; cashiers only have the orders.
  if (!tabs.includes('products')) redirect(wholesalePath(storeId, 'orders'));
  const products = await load((api) =>
    api.products.list(storeId, { limit: WHOLESALE_ROWS_PER_PAGE }),
  );
  return (
    <WholesaleFrame storeId={storeId} tabs={tabs} tab="products">
      <WholesaleProducts storeId={storeId} initial={products} />
    </WholesaleFrame>
  );
}
