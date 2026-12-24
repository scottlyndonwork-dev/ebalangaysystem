import type { Metadata } from 'next';
import { NoAccess } from '@/components/no-access';
import { PromotionsFrame } from '@/components/promotions/promotions-frame';
import { StoriesBoard } from '@/components/promotions/stories-board';
import { getT } from '@/lib/locale';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';
import { STORIES_PER_PAGE } from '@/lib/stories';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:promotions.tabs.stories') };
}

export default async function StoriesPage({
  params,
}: PageProps<'/s/[storeId]/promotions/stories'>) {
  const { storeId } = await params;
  if (!(await getStoreFor(storeId, 'promotions'))) return <NoAccess />;
  const initial = await load((api) => api.stories.list(storeId, { limit: STORIES_PER_PAGE }));
  return (
    <PromotionsFrame storeId={storeId} tab="stories">
      <StoriesBoard storeId={storeId} initial={initial} />
    </PromotionsFrame>
  );
}
