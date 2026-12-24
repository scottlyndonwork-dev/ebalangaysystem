import type { Metadata } from 'next';
import { NoAccess } from '@/components/no-access';
import { FollowerMessages } from '@/components/promotions/follower-messages';
import { PromotionsFrame } from '@/components/promotions/promotions-frame';
import { getLocale, getT } from '@/lib/locale';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';
import { FOLLOWER_PUSHES_PER_PAGE } from '@/lib/stories';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:promotions.tabs.followers') };
}

export default async function FollowersPage({
  params,
}: PageProps<'/s/[storeId]/promotions/followers'>) {
  const { storeId } = await params;
  if (!(await getStoreFor(storeId, 'promotions'))) return <NoAccess />;
  const [locale, quota, initial] = await Promise.all([
    getLocale(),
    load((api) => api.followerPushes.quota(storeId)),
    load((api) => api.followerPushes.list(storeId, { limit: FOLLOWER_PUSHES_PER_PAGE })),
  ]);
  return (
    <PromotionsFrame storeId={storeId} tab="followers">
      <FollowerMessages storeId={storeId} locale={locale} initialQuota={quota} initial={initial} />
    </PromotionsFrame>
  );
}
