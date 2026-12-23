import { idSchema } from '@ebalangay/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PrintNow } from '@/components/orders/print-now';
import { formatClock, formatDateTime } from '@/lib/format';
import { getLocale, getT } from '@/lib/locale';
import { readyBy } from '@/lib/orders';
import { load } from '@/lib/server-api';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:orders.actions.print') };
}

/** Narrow enough for an 80 mm receipt printer; prices are left out on purpose. */
export default async function KitchenTicketPage({
  params,
}: PageProps<'/ticket/[storeId]/[orderId]'>) {
  const { storeId, orderId } = await params;
  if (!idSchema.safeParse(storeId).success || !idSchema.safeParse(orderId).success) notFound();
  const [t, locale, o] = await Promise.all([
    getT(),
    getLocale(),
    load((api) => api.merchantOrders.get(storeId, orderId)),
  ]);
  const due = readyBy(o);
  return (
    <main className="mx-auto flex w-[80mm] max-w-full flex-col gap-3 p-3 font-mono text-sm print:p-0">
      <div className="flex items-center justify-between gap-2 print:hidden">
        <Link href={`/s/${storeId}/orders?order=${o.id}`} className="underline">
          {t('merchant:orders.ticket.back')}
        </Link>
        <PrintNow label={t('merchant:orders.ticket.print')} />
      </div>
      <h1 className="text-center text-2xl font-bold">{o.code}</h1>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3">
        <dt>{t('merchant:orders.ticket.placed')}</dt>
        <dd>{formatDateTime(o.placedAt ?? o.createdAt, locale)}</dd>
        {o.scheduledFor ? (
          <>
            <dt>{t('merchant:orders.ticket.scheduled')}</dt>
            <dd className="font-bold">{formatDateTime(o.scheduledFor, locale)}</dd>
          </>
        ) : null}
        {due ? (
          <>
            <dt>{t('merchant:orders.ticket.due')}</dt>
            <dd className="font-bold">{formatClock(due, locale)}</dd>
          </>
        ) : null}
        {o.customerFirstName ? (
          <>
            <dt>{t('merchant:orders.ticket.customer')}</dt>
            <dd>{o.customerFirstName}</dd>
          </>
        ) : null}
      </dl>
      <p className="text-center font-bold uppercase">
        {o.type !== 'regular' ? t(`merchant:orders.badges.${o.type}`, { time: '' }) : null}
      </p>
      <table className="w-full border-y border-dashed border-black">
        <thead>
          <tr>
            <th className="w-10 text-left">{t('merchant:orders.ticket.qty')}</th>
            <th className="text-left">{t('merchant:orders.panel.items')}</th>
          </tr>
        </thead>
        <tbody>
          {o.items
            .filter((i) => !i.removedAt)
            .map((i) => (
              <tr key={i.id} className="align-top">
                <td className="text-lg font-bold">{i.quantity}</td>
                <td className="py-1">
                  <div className="font-bold">
                    {i.name}
                    {i.variantName ? ` (${i.variantName})` : ''}
                  </div>
                  {i.modifiers.map((m) => (
                    <div key={m.name}>+ {m.name}</div>
                  ))}
                  {i.notes ? <div className="italic">» {i.notes}</div> : null}
                </td>
              </tr>
            ))}
        </tbody>
      </table>
      {o.notes ? (
        <p>
          <span className="font-bold">{t('merchant:orders.ticket.notes')}: </span>
          {o.notes}
        </p>
      ) : null}
    </main>
  );
}
