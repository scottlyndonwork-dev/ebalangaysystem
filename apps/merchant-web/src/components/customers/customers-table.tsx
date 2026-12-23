'use client';
import { type CustomerFilters, queryKeys, useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  type CursorPage,
  formatCentavos,
  type StoreCustomer,
  StoreCustomerFilter,
} from '@ebalangay/shared';
import {
  Button,
  type ColumnDef,
  DataTable,
  Label,
  Textarea,
  useCursorPagination,
} from '@ebalangay/ui-web';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { ActionDialog } from '@/components/action-dialog';
import { FormError } from '@/components/code-form';
import { CUSTOMER_ROWS_PER_PAGE } from '@/lib/customers';
import { formatDate, formatDateTime } from '@/lib/format';
import { useErrorText } from '@/lib/use-error-text';

const FILTERS = Object.values(StoreCustomerFilter);

export function CustomersTable({
  storeId,
  locale,
  initial,
  canBlock,
}: {
  storeId: string;
  locale: Locale;
  /** First page of everyone. */
  initial: CursorPage<StoreCustomer>;
  /** Blocking needs orders.manage; seeing the list only analytics.view. */
  canBlock: boolean;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const qc = useQueryClient();
  const errorText = useErrorText();
  const pages = useCursorPagination();
  const [filter, setFilter] = useState<StoreCustomerFilter>('all');
  const [blocking, setBlocking] = useState<StoreCustomer | null>(null);
  const [reason, setReason] = useState('');
  const [done, setDone] = useState<string | null>(null);

  const query: CustomerFilters = {
    filter,
    limit: CUSTOMER_ROWS_PER_PAGE,
    ...(pages.cursor ? { cursor: pages.cursor } : {}),
  };
  const list = useQuery({
    queryKey: queryKeys.merchants.customers(storeId, query),
    queryFn: ({ signal }) => api.storeCustomers.list(storeId, query, signal),
    placeholderData: keepPreviousData,
    ...(filter === 'all' && !pages.cursor ? { initialData: initial } : {}),
  });
  const refresh = () =>
    qc.invalidateQueries({ queryKey: queryKeys.merchants.customers(storeId).slice(0, -1) });

  const block = useMutation({
    mutationFn: (c: StoreCustomer) =>
      api.storeCustomers.block(storeId, { userId: c.userId, reason: reason.trim() || null }),
    onSuccess: (_, c) => {
      setBlocking(null);
      setDone(t('customers.blockDone', { name: c.name }));
      void refresh();
    },
  });
  const unblock = useMutation({
    mutationFn: (c: StoreCustomer) => api.storeCustomers.unblock(storeId, c.userId),
    onSuccess: (_, c) => {
      setDone(t('customers.unblockDone', { name: c.name }));
      void refresh();
    },
  });

  const columns = useMemo<ColumnDef<StoreCustomer, unknown>[]>(
    () => [
      {
        id: 'name',
        header: t('customers.name'),
        cell: ({ row: { original: c } }) => (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium">{c.name}</span>
            {c.isFollower ? (
              <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium">
                {t('customers.follower')}
              </span>
            ) : null}
            {c.blocked ? (
              <span className="rounded-full bg-danger-soft px-2 py-0.5 text-xs font-medium text-danger">
                {t('customers.blocked')}
              </span>
            ) : null}
          </div>
        ),
        enableHiding: false,
      },
      {
        id: 'orders',
        header: t('customers.orders'),
        cell: ({ row }) => <span className="tabular-nums">{row.original.orderCount}</span>,
      },
      {
        id: 'spend',
        header: t('customers.spend'),
        cell: ({ row }) => (
          <span className="whitespace-nowrap tabular-nums" title={t('customers.spendHint')}>
            {formatCentavos(row.original.totalSpendCentavos)}
          </span>
        ),
      },
      {
        id: 'lastOrder',
        header: t('customers.lastOrder'),
        cell: ({ row: { original: c } }) => (
          <time dateTime={c.lastOrderAt} className="whitespace-nowrap">
            {formatDateTime(c.lastOrderAt, locale)}
          </time>
        ),
      },
      {
        id: 'block',
        header: t('customers.blocked'),
        cell: ({ row: { original: c } }) => (
          <div className="flex flex-col items-start gap-1">
            {c.blocked ? (
              <>
                <span className="text-xs text-muted-foreground">
                  {t('customers.blockedSince', { date: formatDate(c.blocked.createdAt, locale) })}
                </span>
                {c.blocked.reason ? (
                  <span className="max-w-56 break-words text-xs">{c.blocked.reason}</span>
                ) : null}
              </>
            ) : null}
            {canBlock ? (
              c.blocked ? (
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={t('customers.unblockNamed', { name: c.name })}
                  disabled={unblock.isPending}
                  onClick={() => unblock.mutate(c)}
                >
                  {t('customers.unblock')}
                </Button>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={t('customers.blockNamed', { name: c.name })}
                  onClick={() => {
                    block.reset();
                    setReason('');
                    setBlocking(c);
                  }}
                >
                  {t('customers.block')}
                </Button>
              )
            ) : null}
          </div>
        ),
        enableHiding: false,
      },
    ],
    // The mutations' identity changes every render; only their pending state matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, locale, canBlock, unblock.isPending],
  );

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">{t('customers.intro')}</p>
      {done ? (
        <p role="status" className="rounded-md bg-accent-soft px-3 py-2 text-sm">
          {done}
        </p>
      ) : null}
      <FormError>
        {list.error ? errorText(list.error) : unblock.error ? errorText(unblock.error) : null}
      </FormError>
      <DataTable
        caption={t('customers.caption')}
        columns={columns}
        data={list.data?.items ?? []}
        getRowId={(c) => c.userId}
        loading={list.isPending}
        hasNextPage={Boolean(list.data?.nextCursor)}
        hasPreviousPage={pages.hasPreviousPage}
        onNextPage={() => pages.next(list.data?.nextCursor ?? null)}
        onPreviousPage={pages.previous}
        filters={[
          {
            id: 'filter',
            label: t('customers.filter'),
            allLabel: t('customers.filters.all'),
            options: FILTERS.filter((f) => f !== 'all').map((value) => ({
              value,
              label: t(`customers.filters.${value}`),
            })),
            value: filter === 'all' ? null : filter,
            onChange: (v) => {
              setFilter(FILTERS.find((f) => f === v) ?? 'all');
              pages.reset();
            },
          },
        ]}
        labels={{
          search: '',
          columns: t('customers.columns'),
          exportCsv: '',
          previous: t('customers.previous'),
          next: t('customers.next'),
          noResults: t(filter === 'all' ? 'customers.empty' : 'customers.noMatch'),
          sortBy: (column) => t('customers.sortBy', { column }),
        }}
      />
      {blocking ? (
        <ActionDialog
          open
          onOpenChange={(open) => {
            if (!open) setBlocking(null);
          }}
          title={t('customers.blockTitle', { name: blocking.name })}
          submitLabel={t('customers.block')}
          destructive
          busy={block.isPending}
          error={block.error ? errorText(block.error) : null}
          onSubmit={() => block.mutate(blocking)}
        >
          <p className="text-sm">{t('customers.blockBody')}</p>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="block-reason">{t('customers.reason')}</Label>
            <Textarea
              id="block-reason"
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
        </ActionDialog>
      ) : null}
    </div>
  );
}
