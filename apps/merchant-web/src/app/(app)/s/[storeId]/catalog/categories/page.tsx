import type { Metadata } from 'next';
import { CatalogFrame } from '@/components/catalog/catalog-frame';
import { CategoriesEditor } from '@/components/catalog/categories-editor';
import { NoAccess } from '@/components/no-access';
import { SettingsCard } from '@/components/settings/settings-card';
import { getT } from '@/lib/locale';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:catalog.tabs.categories') };
}

export default async function CategoriesPage({
  params,
}: PageProps<'/s/[storeId]/catalog/categories'>) {
  const { storeId } = await params;
  if (!(await getStoreFor(storeId, 'catalog'))) return <NoAccess />;
  const [t, categories] = await Promise.all([getT(), load((api) => api.categories.all(storeId))]);
  return (
    <CatalogFrame storeId={storeId} tab="categories">
      <div className="max-w-4xl">
        <SettingsCard
          title={t('merchant:catalog.categories.title')}
          hint={t('merchant:catalog.categories.hint')}
        >
          <CategoriesEditor storeId={storeId} initial={categories} />
        </SettingsCard>
      </div>
    </CatalogFrame>
  );
}
