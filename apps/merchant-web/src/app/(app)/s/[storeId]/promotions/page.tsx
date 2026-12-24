import type { Metadata } from 'next';
import { NoAccess } from '@/components/no-access';
import { DiscountsTable } from '@/components/promotions/discounts-table';
import { PromotionsFrame } from '@/components/promotions/promotions-frame';
import { DISCOUNTS_PER_PAGE } from '@/lib/discounts';
import { getLocale, getT } from '@/lib/locale';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:nav.promotions') };
}

export default async function PromotionsPage({ params }: PageProps<'/s/[storeId]/promotions'>) {
  const { storeId } = await params;
  if (!(await getStoreFor(storeId, 'promotions'))) return <NoAccess />;
  const [locale, initial] = await Promise.all([
    getLocale(),
    load((api) => api.discounts.list(storeId, { limit: DISCOUNTS_PER_PAGE })),
  ]);
  return (
    <PromotionsFrame storeId={storeId} tab="discounts">
      <DiscountsTable storeId={storeId} locale={locale} initial={initial} />
    </PromotionsFrame>
  );
}
