import type { Metadata } from 'next';
import { CatalogFrame } from '@/components/catalog/catalog-frame';
import { CatalogImport } from '@/components/catalog/catalog-import';
import { NoAccess } from '@/components/no-access';
import { getT } from '@/lib/locale';
import { getStoreFor } from '@/lib/store';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:catalog.tabs.import') };
}

export default async function CatalogImportPage({
  params,
}: PageProps<'/s/[storeId]/catalog/import'>) {
  const { storeId } = await params;
  if (!(await getStoreFor(storeId, 'catalog'))) return <NoAccess />;
  return (
    <CatalogFrame storeId={storeId} tab="import">
      <CatalogImport storeId={storeId} />
    </CatalogFrame>
  );
}
