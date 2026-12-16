import type { Metadata } from 'next';
import { Button } from '@ebalangay/ui-web';
import Link from 'next/link';
import { CatalogFrame } from '@/components/catalog/catalog-frame';
import { ProductsTable } from '@/components/catalog/products-table';
import { NoAccess } from '@/components/no-access';
import { newProductPath, PRODUCTS_PER_PAGE } from '@/lib/catalog';
import { getT } from '@/lib/locale';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:nav.catalog') };
}

export default async function ProductsPage({ params }: PageProps<'/s/[storeId]/catalog'>) {
  const { storeId } = await params;
  if (!(await getStoreFor(storeId, 'catalog'))) return <NoAccess />;
  const [t, [products, categories]] = await Promise.all([
    getT(),
    load((api) =>
      Promise.all([
        api.products.list(storeId, { limit: PRODUCTS_PER_PAGE }),
        api.categories.all(storeId),
      ]),
    ),
  ]);
  return (
    <CatalogFrame storeId={storeId} tab="products">
      <div>
        <Button asChild>
          <Link href={newProductPath(storeId)}>{t('merchant:catalog.editor.add')}</Link>
        </Button>
      </div>
      <ProductsTable storeId={storeId} initial={products} categories={categories} />
    </CatalogFrame>
  );
}
