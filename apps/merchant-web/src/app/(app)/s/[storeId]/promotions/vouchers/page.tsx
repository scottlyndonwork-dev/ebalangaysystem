import type { Metadata } from 'next';
import { NoAccess } from '@/components/no-access';
import { PromotionsFrame } from '@/components/promotions/promotions-frame';
import { VouchersTable } from '@/components/promotions/vouchers-table';
import { getLocale, getT } from '@/lib/locale';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';
import { VOUCHERS_PER_PAGE } from '@/lib/vouchers';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:promotions.tabs.vouchers') };
}

export default async function VouchersPage({
  params,
}: PageProps<'/s/[storeId]/promotions/vouchers'>) {
  const { storeId } = await params;
  if (!(await getStoreFor(storeId, 'promotions'))) return <NoAccess />;
  const [locale, initial] = await Promise.all([
    getLocale(),
    load((api) => api.vouchers.list(storeId, { limit: VOUCHERS_PER_PAGE })),
  ]);
  return (
    <PromotionsFrame storeId={storeId} tab="vouchers">
      <VouchersTable storeId={storeId} locale={locale} initial={initial} />
    </PromotionsFrame>
  );
}
