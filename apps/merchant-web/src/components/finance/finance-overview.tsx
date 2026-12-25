'use client';
import { queryKeys, useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  type CursorPage,
  formatCentavos,
  type MerchantBalance,
  type MerchantTransaction,
} from '@ebalangay/shared';
import { type ColumnDef, DataTable, StatCard, useCursorPagination } from '@ebalangay/ui-web';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo } from 'react';
import { Section } from '@/components/analytics/analytics-tables';
import { FormError } from '@/components/code-form';
import { FINANCE_ROWS_PER_PAGE, financePath } from '@/lib/finance';
import { formatDate, formatDateTime } from '@/lib/format';
import { useErrorText } from '@/lib/use-error-text';
import { Money, useTableLabels } from './parts';

/** Balance, when the next payout comes (or why it waits) and every ledger entry. */
export function FinanceOverview({
  storeId,
  locale,
  balance,
  initialTransactions,
}: {
  storeId: string;
  locale: Locale;
  balance: MerchantBalance;
  initialTransactions: CursorPage<MerchantTransaction>;
}) {
  const { t } = useTranslation('merchant');
  const k = 'finance.overview';
  const minimum = formatCentavos(balance.minSettlementCentavos);
  const blocked = balance.blockedBy;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label={t(`${k}.balance`)} value={<Money centavos={balance.balanceCentavos} />} />
        <StatCard
          label={t(`${k}.unsettled`)}
          value={<Money centavos={balance.unsettledCentavos} />}
        />
        <StatCard
          label={t(`${k}.nextDate`)}
          value={
            balance.nextSettlementAt ? (
              <time dateTime={balance.nextSettlementAt} className="text-xl">
                {formatDateTime(balance.nextSettlementAt, locale)}
              </time>
            ) : (
              <span className="text-xl text-muted-foreground">{t(`${k}.notScheduled`)}</span>
            )
          }
        />
      </div>
      <p className="text-sm text-muted-foreground">
        {t(`${k}.balanceHint`)} {t(`${k}.unsettledHint`)}{' '}
        {t(`${k}.every`, { count: balance.intervalHours })} ·{' '}
        {t(`${k}.minimum`, { amount: minimum })}
      </p>
      {blocked ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 rounded-md bg-accent-soft px-3 py-2 text-sm"
        >
          <span>
            {t(`${k}.blocked.${blocked}`, {
              amount: minimum,
              date: balance.nextSettlementAt ? formatDate(balance.nextSettlementAt, locale) : '',
            })}
          </span>
          {blocked === 'no_payout_account' ? (
            <Link
              href={financePath(storeId, 'payouts')}
              className="font-medium text-primary hover:underline"
            >
              {t(`${k}.addAccount`)}
            </Link>
          ) : null}
        </div>
      ) : null}
      <Section title={t(`${k}.history`)} hint={t(`${k}.historyHint`)}>
        <TransactionsTable storeId={storeId} locale={locale} initial={initialTransactions} />
      </Section>
    </div>
  );
}

function TransactionsTable({
  storeId,
  locale,
  initial,
}: {
  storeId: string;
  locale: Locale;
  initial: CursorPage<MerchantTransaction>;
}) {
  const { t } = useTranslation('merchant');
  const k = 'finance.overview';
  const api = useApiClient();
  const errorText = useErrorText();
  const pages = useCursorPagination();
  const labels = useTableLabels(t(`${k}.empty`));
  const query = {
    limit: FINANCE_ROWS_PER_PAGE,
    ...(pages.cursor ? { cursor: pages.cursor } : {}),
  };
  const list = useQuery({
    queryKey: [...queryKeys.merchants.transactions(storeId), query],
    queryFn: ({ signal }) => api.merchantFinance.transactions(storeId, query, signal),
    placeholderData: keepPreviousData,
    ...(pages.cursor ? {} : { initialData: initial }),
  });

  const columns = useMemo<ColumnDef<MerchantTransaction, unknown>[]>(
    () => [
      {
        id: 'date',
        header: t(`${k}.date`),
        cell: ({ row: { original: tx } }) => (
          <time dateTime={tx.createdAt} className="whitespace-nowrap">
            {formatDateTime(tx.createdAt, locale)}
          </time>
        ),
        enableHiding: false,
      },
      {
        id: 'type',
        header: t(`${k}.type`),
        cell: ({ row }) => t(`${k}.types.${row.original.type}`),
      },
      {
        id: 'details',
        header: t(`${k}.details`),
        cell: ({ row }) => <span className="break-words">{row.original.description}</span>,
      },
      {
        id: 'amount',
        header: t(`${k}.amount`),
        cell: ({ row }) => <Money centavos={row.original.amountCentavos} signed />,
        enableHiding: false,
      },
      {
        id: 'balanceAfter',
        header: t(`${k}.balanceAfter`),
        cell: ({ row }) => <Money centavos={row.original.balanceAfterCentavos} />,
      },
    ],
    [t, locale],
  );

  return (
    <div className="flex flex-col gap-2">
      <FormError>{list.error ? errorText(list.error) : null}</FormError>
      <DataTable
        caption={t(`${k}.caption`)}
        columns={columns}
        data={list.data?.items ?? []}
        getRowId={(tx) => tx.id}
        loading={list.isPending}
        hasNextPage={Boolean(list.data?.nextCursor)}
        hasPreviousPage={pages.hasPreviousPage}
        onNextPage={() => pages.next(list.data?.nextCursor ?? null)}
        onPreviousPage={pages.previous}
        labels={labels}
      />
    </div>
  );
}
