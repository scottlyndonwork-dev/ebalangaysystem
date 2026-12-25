'use client';
import { queryKeys, useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  type CursorPage,
  type MerchantSettlement,
  type SettlementStatus,
  settlementStatusSchema,
} from '@ebalangay/shared';
import {
  Button,
  type ColumnDef,
  DataTable,
  Dialog,
  Skeleton,
  useCursorPagination,
} from '@ebalangay/ui-web';
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { FileText } from 'lucide-react';
import { useMemo, useState } from 'react';
import { FormError } from '@/components/code-form';
import { FINANCE_ROWS_PER_PAGE, openSignedLink, settlementBreakdown } from '@/lib/finance';
import { formatDate } from '@/lib/format';
import { useErrorText } from '@/lib/use-error-text';
import { Money, Pill, useTableLabels } from './parts';

const k = 'finance.settlements';
const STATUS_TONE = { open: 'muted', closed: 'waiting', paid: 'good' } as const;

/** Settlement history with a breakdown per settlement and its statement PDF. */
export function SettlementsTable({
  storeId,
  locale,
  initial,
}: {
  storeId: string;
  locale: Locale;
  /** First page, any status. */
  initial: CursorPage<MerchantSettlement>;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const errorText = useErrorText();
  const pages = useCursorPagination();
  const [status, setStatus] = useState<SettlementStatus | null>(null);
  const [open, setOpen] = useState<MerchantSettlement | null>(null);
  const labels = useTableLabels(t(status ? `${k}.noMatch` : `${k}.empty`));

  const query = {
    limit: FINANCE_ROWS_PER_PAGE,
    ...(status ? { status } : {}),
    ...(pages.cursor ? { cursor: pages.cursor } : {}),
  };
  const list = useQuery({
    queryKey: queryKeys.merchants.settlements(storeId, query),
    queryFn: ({ signal }) => api.merchantFinance.settlements(storeId, query, signal),
    placeholderData: keepPreviousData,
    ...(!status && !pages.cursor ? { initialData: initial } : {}),
  });
  const statement = useMutation({
    mutationFn: (s: MerchantSettlement) =>
      openSignedLink(() => api.merchantFinance.statement(storeId, s.id)),
  });

  const columns = useMemo<ColumnDef<MerchantSettlement, unknown>[]>(() => {
    const range = (s: MerchantSettlement) => ({
      from: formatDate(s.periodStart, locale),
      to: formatDate(s.periodEnd, locale),
    });
    return [
      {
        id: 'period',
        header: t(`${k}.period`),
        cell: ({ row: { original: s } }) => (
          <span className="whitespace-nowrap">
            {range(s).from} – {range(s).to}
          </span>
        ),
        enableHiding: false,
      },
      {
        id: 'orders',
        header: t(`${k}.orders`),
        cell: ({ row }) => <span className="tabular-nums">{row.original.orderCount}</span>,
      },
      {
        id: 'gross',
        header: t(`${k}.gross`),
        cell: ({ row }) => <Money centavos={row.original.grossCentavos} />,
      },
      {
        id: 'net',
        header: t(`${k}.net`),
        cell: ({ row }) => (
          <span className="font-medium">
            <Money centavos={row.original.netPayableCentavos} />
          </span>
        ),
        enableHiding: false,
      },
      {
        id: 'status',
        header: t(`${k}.status`),
        cell: ({ row: { original: s } }) => (
          <div className="flex flex-col items-start gap-0.5">
            <Pill tone={STATUS_TONE[s.status]}>{t(`${k}.statuses.${s.status}`)}</Pill>
            {s.paidAt ? (
              <span className="text-xs text-muted-foreground">
                {t(`${k}.paidOn`, { date: formatDate(s.paidAt, locale) })}
              </span>
            ) : s.payout?.status === 'failed' ? (
              <span className="text-xs text-danger">{t(`${k}.payoutStatuses.failed`)}</span>
            ) : null}
          </div>
        ),
      },
      {
        id: 'actions',
        header: '',
        cell: ({ row: { original: s } }) => (
          <div className="flex justify-end gap-1">
            <Button
              variant="outline"
              size="sm"
              aria-label={t(`${k}.detailsNamed`, range(s))}
              onClick={() => setOpen(s)}
            >
              {t(`${k}.details`)}
            </Button>
            {s.status === 'open' ? null : (
              <Button
                variant="ghost"
                size="sm"
                aria-label={t(`${k}.statementNamed`, range(s))}
                disabled={statement.isPending}
                onClick={() => statement.mutate(s)}
              >
                <FileText className="size-4" aria-hidden />
                {t(`${k}.statement`)}
              </Button>
            )}
          </div>
        ),
        enableHiding: false,
      },
    ];
    // Only the pending state of the mutation matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, locale, statement.isPending]);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">{t(`${k}.intro`)}</p>
      <FormError>
        {list.error ? errorText(list.error) : statement.error ? t(`${k}.statementFailed`) : null}
      </FormError>
      <DataTable
        caption={t(`${k}.caption`)}
        columns={columns}
        data={list.data?.items ?? []}
        getRowId={(s) => s.id}
        loading={list.isPending}
        hasNextPage={Boolean(list.data?.nextCursor)}
        hasPreviousPage={pages.hasPreviousPage}
        onNextPage={() => pages.next(list.data?.nextCursor ?? null)}
        onPreviousPage={pages.previous}
        filters={[
          {
            id: 'status',
            label: t(`${k}.status`),
            allLabel: t('finance.table.filterAll'),
            options: settlementStatusSchema.options.map((value) => ({
              value,
              label: t(`${k}.statuses.${value}`),
            })),
            value: status,
            onChange: (v) => {
              setStatus(settlementStatusSchema.options.find((s) => s === v) ?? null);
              pages.reset();
            },
          },
        ]}
        labels={labels}
      />
      {open ? (
        <SettlementDialog
          storeId={storeId}
          locale={locale}
          settlement={open}
          onClose={() => setOpen(null)}
          onStatement={() => statement.mutate(open)}
          statementBusy={statement.isPending}
        />
      ) : null}
    </div>
  );
}

function SettlementDialog({
  storeId,
  locale,
  settlement: s,
  onClose,
  onStatement,
  statementBusy,
}: {
  storeId: string;
  locale: Locale;
  settlement: MerchantSettlement;
  onClose: () => void;
  onStatement: () => void;
  statementBusy: boolean;
}) {
  const { t } = useTranslation(['merchant', 'common']);
  const api = useApiClient();
  const errorText = useErrorText();
  const items = useInfiniteQuery({
    queryKey: [...queryKeys.merchants.settlement(storeId, s.id), 'items'],
    queryFn: ({ pageParam, signal }) =>
      api.merchantFinance.settlementItems(
        storeId,
        s.id,
        { limit: FINANCE_ROWS_PER_PAGE, ...(pageParam ? { cursor: pageParam } : {}) },
        signal,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  // Optional lines show only when they hold money; sales, commission, fees and net always do.
  const lines = settlementBreakdown(s).filter(
    (l) => l.amountCentavos !== 0 || ['gross', 'commission', 'fees', 'net'].includes(l.key),
  );
  const payout = s.payout;
  const rows = items.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      title={t(`${k}.detailTitle`, {
        from: formatDate(s.periodStart, locale),
        to: formatDate(s.periodEnd, locale),
      })}
      closeLabel={t('common:actions.close')}
      className="max-w-lg"
    >
      <div className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto">
        <div className="flex flex-wrap items-center gap-2">
          <Pill tone={STATUS_TONE[s.status]}>{t(`${k}.statuses.${s.status}`)}</Pill>
          <span className="text-sm text-muted-foreground">
            {t(`${k}.orders`)}: {s.orderCount}
          </span>
          {s.status === 'open' ? null : (
            <Button
              variant="outline"
              size="sm"
              className="ml-auto"
              disabled={statementBusy}
              onClick={onStatement}
            >
              <FileText className="size-4" aria-hidden />
              {t(`${k}.statement`)}
            </Button>
          )}
        </div>
        <dl className="flex flex-col gap-1.5 text-sm">
          {lines.map((l) => (
            <div
              key={l.key}
              className={
                l.key === 'net'
                  ? 'flex justify-between border-t pt-2 font-semibold'
                  : 'flex justify-between'
              }
            >
              <dt>{t(`${k}.breakdown.${l.key}`)}</dt>
              <dd>
                <Money centavos={l.amountCentavos} />
              </dd>
            </div>
          ))}
        </dl>
        {payout ? (
          <div className="flex flex-col gap-1 rounded-md bg-muted px-3 py-2 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{t(`${k}.payout`)}</span>
              <Pill tone={payout.status === 'failed' ? 'bad' : 'muted'}>
                {t(`${k}.payoutStatuses.${payout.status}`)}
              </Pill>
              <Money centavos={payout.amountCentavos} />
            </div>
            <span>{t(`${k}.sentTo`, { to: payout.destinationLabel })}</span>
            {payout.scheduledFor && payout.status === 'pending' ? (
              <span>{t(`${k}.sendOn`, { date: formatDate(payout.scheduledFor, locale) })}</span>
            ) : null}
            {payout.underReview && payout.status === 'pending' ? (
              <span>{t(`${k}.held`)}</span>
            ) : null}
            {payout.status === 'failed' && payout.failureReason ? (
              <span className="text-danger">
                {t(`${k}.failedBecause`, { reason: payout.failureReason })}
              </span>
            ) : null}
          </div>
        ) : null}
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">{t(`${k}.entries`)}</h3>
          {items.isPending ? (
            <Skeleton className="h-16" />
          ) : items.error ? (
            <FormError>{errorText(items.error)}</FormError>
          ) : rows.length ? (
            <ul className="flex flex-col divide-y rounded-md border text-sm">
              {rows.map((i) => (
                <li key={i.id} className="flex items-start justify-between gap-3 px-3 py-2">
                  <div className="flex min-w-0 flex-col">
                    <span className="font-medium">
                      {t(`${k}.entryTypes.${i.type}`)}
                      {i.orderCode ? ` · ${i.orderCode}` : ''}
                    </span>
                    <span className="break-words text-xs text-muted-foreground">
                      {i.description}
                    </span>
                  </div>
                  <Money centavos={i.amountCentavos} signed />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{t(`${k}.entriesEmpty`)}</p>
          )}
          {items.hasNextPage ? (
            <Button
              variant="outline"
              size="sm"
              className="self-start"
              disabled={items.isFetchingNextPage}
              onClick={() => void items.fetchNextPage()}
            >
              {t(`${k}.more`)}
            </Button>
          ) : null}
        </div>
      </div>
    </Dialog>
  );
}
