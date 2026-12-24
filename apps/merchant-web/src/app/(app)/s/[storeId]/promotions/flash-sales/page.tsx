import type { Metadata } from 'next';
import { NoAccess } from '@/components/no-access';
import { FlashSalesTable } from '@/components/promotions/flash-sales-table';
import { PromotionsFrame } from '@/components/promotions/promotions-frame';
import { SALES_PER_PAGE } from '@/lib/flash-sales';
import { getLocale, getT } from '@/lib/locale';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:promotions.tabs.flashSales') };
}

export default async function FlashSalesPage({
  params,
}: PageProps<'/s/[storeId]/promotions/flash-sales'>) {
  const { storeId } = await params;
  if (!(await getStoreFor(storeId, 'promotions'))) return <NoAccess />;
  const [locale, initial] = await Promise.all([
    getLocale(),
    load((api) => api.flashSales.list(storeId, { scope: 'own', limit: SALES_PER_PAGE })),
  ]);
  return (
    <PromotionsFrame storeId={storeId} tab="flashSales">
      <FlashSalesTable storeId={storeId} locale={locale} initial={initial} />
    </PromotionsFrame>
  );
}
