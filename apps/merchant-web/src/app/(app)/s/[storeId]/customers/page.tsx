import type { Metadata } from 'next';
import { CustomersTable } from '@/components/customers/customers-table';
import { NoAccess } from '@/components/no-access';
import { CUSTOMER_ROWS_PER_PAGE } from '@/lib/customers';
import { getLocale, getT } from '@/lib/locale';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:nav.customers') };
}

export default async function CustomersPage({ params }: PageProps<'/s/[storeId]/customers'>) {
  const { storeId } = await params;
  const store = await getStoreFor(storeId, 'customers');
  if (!store) return <NoAccess />;
  const [t, locale, initial] = await Promise.all([
    getT(),
    getLocale(),
    load((api) => api.storeCustomers.list(storeId, { limit: CUSTOMER_ROWS_PER_PAGE })),
  ]);
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{t('merchant:nav.customers')}</h1>
      <CustomersTable
        storeId={storeId}
        locale={locale}
        initial={initial}
        canBlock={store.access.permissions.includes('orders.manage')}
      />
    </div>
  );
}
