import type { Metadata } from 'next';
import { EditorFrame } from '@/components/catalog/editor-frame';
import { ProductEditor } from '@/components/catalog/product-editor';
import { NoAccess } from '@/components/no-access';
import { getT } from '@/lib/locale';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:catalog.editor.add') };
}

export default async function NewProductPage({ params }: PageProps<'/s/[storeId]/catalog/new'>) {
  const { storeId } = await params;
  if (!(await getStoreFor(storeId, 'catalog'))) return <NoAccess />;
  const [t, [categories, ai]] = await Promise.all([
    getT(),
    load((api) => Promise.all([api.categories.all(storeId), api.merchants.aiFeatures(storeId)])),
  ]);
  return (
    <EditorFrame storeId={storeId} title={t('merchant:catalog.editor.add')}>
      <ProductEditor
        storeId={storeId}
        initial={null}
        categories={categories}
        canDescribe={ai.productDescription}
      />
    </EditorFrame>
  );
}
