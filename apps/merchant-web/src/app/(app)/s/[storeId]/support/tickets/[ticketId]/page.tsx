import { idSchema } from '@ebalangay/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { NoAccess } from '@/components/no-access';
import { SupportHeader } from '@/components/support/support-header';
import { TicketThread } from '@/components/support/ticket-thread';
import { getLocale, getT } from '@/lib/locale';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';
import { MESSAGES_PER_PAGE, supportPath } from '@/lib/support';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:nav.support') };
}

export default async function TicketPage({
  params,
  searchParams,
}: PageProps<'/s/[storeId]/support/tickets/[ticketId]'>) {
  const { storeId, ticketId } = await params;
  if (!idSchema.safeParse(ticketId).success) notFound();
  if (!(await getStoreFor(storeId, 'support'))) return <NoAccess />;
  const [t, locale, [ticket, messages], query] = await Promise.all([
    getT(),
    getLocale(),
    load((api) =>
      Promise.all([
        api.support.ticket(ticketId),
        api.support.messages(ticketId, { limit: MESSAGES_PER_PAGE }),
      ]),
    ),
    searchParams,
  ]);
  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <SupportHeader storeId={storeId} current="tickets" />
      <Link
        href={supportPath(storeId)}
        className="self-start text-sm font-medium text-primary hover:underline"
      >
        {t('merchant:support.detail.back')}
      </Link>
      <TicketThread
        key={ticket.id}
        locale={locale}
        initialTicket={ticket}
        initialMessages={messages}
        justSent={query.sent === '1'}
      />
    </div>
  );
}
