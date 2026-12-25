'use client';
import { queryKeys, useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  type CursorPage,
  type Ticket,
  type TicketStatus,
  ticketStatusSchema,
} from '@ebalangay/shared';
import { type ColumnDef, DataTable, useCursorPagination } from '@ebalangay/ui-web';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { FormError } from '@/components/code-form';
import { Pill } from '@/components/finance/parts';
import { formatDateTime } from '@/lib/format';
import { supportPath, TICKET_ROWS_PER_PAGE, TICKET_TONE } from '@/lib/support';
import { useErrorText } from '@/lib/use-error-text';

const k = 'support.tickets';

/** The signed-in person's tickets, newest first. */
export function TicketsTable({
  storeId,
  locale,
  initial,
}: {
  storeId: string;
  locale: Locale;
  initial: CursorPage<Ticket>;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const router = useRouter();
  const errorText = useErrorText();
  const pages = useCursorPagination();
  const [status, setStatus] = useState<TicketStatus | null>(null);
  const query = {
    limit: TICKET_ROWS_PER_PAGE,
    ...(status ? { status } : {}),
    ...(pages.cursor ? { cursor: pages.cursor } : {}),
  };
  const list = useQuery({
    queryKey: queryKeys.support.tickets(query),
    queryFn: ({ signal }) => api.support.tickets(query, signal),
    placeholderData: keepPreviousData,
    ...(!status && !pages.cursor ? { initialData: initial } : {}),
  });
  const ticketPath = (ticket: Ticket) =>
    supportPath(storeId, `tickets/${encodeURIComponent(ticket.id)}`);

  const columns = useMemo<ColumnDef<Ticket, unknown>[]>(
    () => [
      {
        id: 'subject',
        header: t(`${k}.subject`),
        cell: ({ row: { original: tk } }) => (
          <div className="flex flex-col">
            <Link href={ticketPath(tk)} className="font-medium hover:underline">
              {tk.subject}
            </Link>
            <span className="text-xs text-muted-foreground">
              {tk.code} · {t(`support.categories.${tk.category}`)}
            </span>
          </div>
        ),
        enableHiding: false,
      },
      {
        id: 'order',
        header: t(`${k}.order`),
        cell: ({ row }) => (
          <span className="whitespace-nowrap">{row.original.orderCode ?? ''}</span>
        ),
      },
      {
        id: 'status',
        header: t(`${k}.status`),
        cell: ({ row: { original: tk } }) => (
          <Pill tone={TICKET_TONE[tk.status]}>{t(`support.statuses.${tk.status}`)}</Pill>
        ),
        enableHiding: false,
      },
      {
        id: 'updated',
        header: t(`${k}.updated`),
        cell: ({ row: { original: tk } }) => (
          <time dateTime={tk.updatedAt} className="whitespace-nowrap">
            {formatDateTime(tk.updatedAt, locale)}
          </time>
        ),
      },
    ],
    // ticketPath only depends on storeId.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, locale, storeId],
  );

  return (
    <div className="flex flex-col gap-2">
      <FormError>{list.error ? errorText(list.error) : null}</FormError>
      <DataTable
        caption={t(`${k}.caption`)}
        columns={columns}
        data={list.data?.items ?? []}
        getRowId={(tk) => tk.id}
        loading={list.isPending}
        hasNextPage={Boolean(list.data?.nextCursor)}
        hasPreviousPage={pages.hasPreviousPage}
        onNextPage={() => pages.next(list.data?.nextCursor ?? null)}
        onPreviousPage={pages.previous}
        onRowClick={(tk) => router.push(ticketPath(tk))}
        filters={[
          {
            id: 'status',
            label: t(`${k}.status`),
            allLabel: t(`${k}.filterAll`),
            options: ticketStatusSchema.options.map((value) => ({
              value,
              label: t(`support.statuses.${value}`),
            })),
            value: status,
            onChange: (v) => {
              setStatus(ticketStatusSchema.options.find((s) => s === v) ?? null);
              pages.reset();
            },
          },
        ]}
        labels={{
          search: '',
          columns: t(`${k}.columns`),
          exportCsv: '',
          previous: t(`${k}.previous`),
          next: t(`${k}.next`),
          noResults: t(status ? `${k}.noMatch` : `${k}.empty`),
          sortBy: (column) => t(`${k}.sortBy`, { column }),
        }}
      />
    </div>
  );
}
