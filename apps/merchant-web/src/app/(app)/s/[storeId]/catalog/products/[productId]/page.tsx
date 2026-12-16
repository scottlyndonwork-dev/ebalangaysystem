import { idSchema } from '@ebalangay/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { EditorFrame } from '@/components/catalog/editor-frame';
import { ProductEditor } from '@/components/catalog/product-editor';
import { NoAccess } from '@/components/no-access';
import { getT } from '@/lib/locale';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:catalog.editor.edit') };
}

export default async function ProductPage({
  params,
  searchParams,
}: PageProps<'/s/[storeId]/catalog/products/[productId]'>) {
  const { storeId, productId } = await params;
  if (!(await getStoreFor(storeId, 'catalog'))) return <NoAccess />;
  if (!idSchema.safeParse(productId).success) notFound();
  const [product, categories, ai] = await load((api) =>
    Promise.all([
      api.products.get(storeId, productId),
      api.categories.all(storeId),
      api.merchants.aiFeatures(storeId),
    ]),
  );
  return (
    <EditorFrame storeId={storeId} title={product.name}>
      <ProductEditor
        key={product.id}
        storeId={storeId}
        initial={product}
        categories={categories}
        canDescribe={ai.productDescription}
        photosMissing={(await searchParams).photos === 'missing'}
      />
    </EditorFrame>
  );
}
