import type { Metadata } from 'next';
import { NoAccess } from '@/components/no-access';
import { StoreReviews } from '@/components/reviews/store-reviews';
import { REVIEWS_PER_PAGE, TREND_WEEKS } from '@/lib/customers';
import { getLocale, getT } from '@/lib/locale';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:nav.reviews') };
}

export default async function ReviewsPage({ params }: PageProps<'/s/[storeId]/reviews'>) {
  const { storeId } = await params;
  const store = await getStoreFor(storeId, 'reviews');
  if (!store) return <NoAccess />;
  const [t, locale, [summary, trend, reviews]] = await Promise.all([
    getT(),
    getLocale(),
    load((api) =>
      Promise.all([
        api.merchantReviews.summary(storeId),
        api.merchantReviews.trend(storeId, TREND_WEEKS),
        api.merchantReviews.list(storeId, { limit: REVIEWS_PER_PAGE }),
      ]),
    ),
  ]);
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{t('merchant:nav.reviews')}</h1>
      <StoreReviews
        storeId={storeId}
        locale={locale}
        canReply={store.access.permissions.includes('orders.manage')}
        initialSummary={summary}
        initialTrend={trend}
        initialReviews={reviews}
      />
    </div>
  );
}
