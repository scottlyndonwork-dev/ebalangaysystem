import { idSchema } from '@ebalangay/shared';
import type { Metadata } from 'next';
import { NoAccess } from '@/components/no-access';
import { NewTicketForm } from '@/components/support/new-ticket-form';
import { SupportHeader } from '@/components/support/support-header';
import { getT } from '@/lib/locale';
import { serverApi } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';
import { canAttachOrder } from '@/lib/support';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:support.form.title') };
}

export default async function NewTicketPage({
  params,
  searchParams,
}: PageProps<'/s/[storeId]/support/new'>) {
  const { storeId } = await params;
  const store = await getStoreFor(storeId, 'support');
  if (!store) return <NoAccess />;
  const attach = canAttachOrder(store.access);
  const t = await getT();
  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <SupportHeader storeId={storeId} current={null} />
      <h2 className="text-lg font-semibold">{t('merchant:support.form.title')}</h2>
      <NewTicketForm
        storeId={storeId}
        canAttachOrder={attach}
        initialOrder={attach ? await orderFromLink(storeId, (await searchParams).order) : null}
      />
    </div>
  );
}

/** The order from "Report a problem", when it is one of this store's; otherwise none. */
async function orderFromLink(storeId: string, value: string | string[] | undefined) {
  const id = idSchema.safeParse(value);
  if (!id.success) return null;
  try {
    const order = await (await serverApi()).merchantOrders.get(storeId, id.data);
    return { id: order.id, code: order.code };
  } catch {
    return null;
  }
}
