import { hasWholesale } from '@ebalangay/shared';
import type { Metadata } from 'next';
import { AnalyticsDashboard } from '@/components/analytics/analytics-dashboard';
import { NoAccess } from '@/components/no-access';
import { getLocale, getT } from '@/lib/locale';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:nav.analytics') };
}

export default async function AnalyticsPage({ params }: PageProps<'/s/[storeId]/analytics'>) {
  const { storeId } = await params;
  const store = await getStoreFor(storeId, 'analytics');
  if (!store) return <NoAccess />;
  const [t, locale, initial] = await Promise.all([
    getT(),
    getLocale(),
    load((api) => api.merchantAnalytics.get(storeId)),
  ]);
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{t('merchant:nav.analytics')}</h1>
      <AnalyticsDashboard
        storeId={storeId}
        locale={locale}
        initial={initial}
        showWholesale={hasWholesale(store.profile)}
      />
    </div>
  );
}
