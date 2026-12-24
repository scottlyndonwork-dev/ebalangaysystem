'use client';
import { queryKeys, useApiClient, type VoucherFilters } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import { type CursorPage, formatCentavos, type MerchantVoucher } from '@ebalangay/shared';
import { Button, type ColumnDef, cn, DataTable, useCursorPagination } from '@ebalangay/ui-web';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { FormError } from '@/components/code-form';
import { formatDateTime } from '@/lib/format';
import { useErrorText } from '@/lib/use-error-text';
import {
  VOUCHER_FILTERS,
  type VoucherFilter,
  VOUCHERS_PER_PAGE,
  type VoucherState,
  voucherState,
} from '@/lib/vouchers';
import { VoucherEditor } from './voucher-editor';

const STATE_STYLE: Record<VoucherState, string> = {
  running: 'bg-accent-soft text-accent',
  scheduled: 'bg-muted',
  paused: 'bg-danger-soft text-danger',
  usedUp: 'bg-muted text-muted-foreground',
  ended: 'bg-muted text-muted-foreground',
};

export function VouchersTable({
  storeId,
  locale,
  initial,
}: {
  storeId: string;
  locale: Locale;
  initial: CursorPage<MerchantVoucher>;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const qc = useQueryClient();
  const errorText = useErrorText();
  const pages = useCursorPagination();
  const [filter, setFilter] = useState<VoucherFilter>('all');
  const [editing, setEditing] = useState<MerchantVoucher | 'new' | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const k = 'promotions.vouchers';

  const query: VoucherFilters = {
    limit: VOUCHERS_PER_PAGE,
    ...(filter === 'all' ? {} : { isActive: filter === 'active' }),
    ...(pages.cursor ? { cursor: pages.cursor } : {}),
  };
  const list = useQuery({
    queryKey: queryKeys.merchants.vouchers(storeId, query),
    queryFn: ({ signal }) => api.vouchers.list(storeId, query, signal),
    placeholderData: keepPreviousData,
    ...(filter === 'all' && !pages.cursor ? { initialData: initial } : {}),
  });
  const refresh = () =>
    qc.invalidateQueries({ queryKey: queryKeys.merchants.vouchers(storeId).slice(0, -1) });

  const toggle = useMutation({
    mutationFn: (v: MerchantVoucher) =>
      api.vouchers.update(storeId, v.id, { isActive: !v.isActive }),
    onSuccess: (v) => {
      setDone(t(v.isActive ? `${k}.resumed` : `${k}.paused`, { code: v.code }));
      void refresh();
    },
  });

  const columns = useMemo<ColumnDef<MerchantVoucher, unknown>[]>(
    () => [
      {
        id: 'code',
        header: t(`${k}.code`),
        enableHiding: false,
        cell: ({ row: { original: v } }) => {
          const state = voucherState(v);
          return (
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono font-medium">{v.code}</span>
                <span
                  className={cn('rounded-full px-2 py-0.5 text-xs font-medium', STATE_STYLE[state])}
                >
                  {t(`${k}.state.${state}`)}
                </span>
              </div>
              <span className="text-xs text-muted-foreground">{v.title}</span>
            </div>
          );
        },
      },
      {
        id: 'value',
        header: t(`${k}.value`),
        cell: ({ row: { original: v } }) => (
          <div className="flex flex-col whitespace-nowrap">
            <span>
              {v.discountType === 'fixed'
                ? t(`${k}.amountOff`, { amount: formatCentavos(v.amountCentavos) })
                : v.discountType === 'percent'
                  ? t(`${k}.percentOff`, { percent: v.percentBps / 100 })
                  : t(`${k}.freeDelivery`)}
            </span>
            {v.minSpendCentavos > 0 ? (
              <span className="text-xs text-muted-foreground">
                {t(`${k}.minSpend`, { amount: formatCentavos(v.minSpendCentavos) })}
              </span>
            ) : null}
          </div>
        ),
      },
      {
        id: 'who',
        header: t(`${k}.who`),
        cell: ({ row: { original: v } }) => (
          <div className="flex flex-col">
            <span>{t(`${k}.form.segments.${v.segment}`)}</span>
            <span className="text-xs text-muted-foreground">
              {t(v.isPublic ? `${k}.public` : `${k}.private`)}
            </span>
          </div>
        ),
      },
      {
        id: 'uses',
        header: t(`${k}.uses`),
        cell: ({ row: { original: v } }) => (
          <span className="whitespace-nowrap tabular-nums">
            {v.usageLimit === null
              ? t(`${k}.usedNoLimit`, { used: v.usedCount })
              : t(`${k}.usedOf`, { used: v.usedCount, limit: v.usageLimit })}
          </span>
        ),
      },
      {
        id: 'schedule',
        header: t(`${k}.schedule`),
        cell: ({ row: { original: v } }) => (
          <span className="whitespace-nowrap">
            {t('promotions.discounts.window', {
              start: formatDateTime(v.startsAt, locale),
              end: formatDateTime(v.endsAt, locale),
            })}
          </span>
        ),
      },
      {
        id: 'customers',
        header: t(`${k}.customers`),
        cell: ({ row }) => <span className="tabular-nums">{row.original.stats.customers}</span>,
      },
      {
        id: 'given',
        header: t(`${k}.given`),
        cell: ({ row }) => (
          <span className="whitespace-nowrap tabular-nums">
            {formatCentavos(row.original.stats.discountCentavos)}
          </span>
        ),
      },
      {
        id: 'sales',
        header: t(`${k}.sales`),
        cell: ({ row }) => (
          <span className="whitespace-nowrap tabular-nums">
            {formatCentavos(row.original.stats.salesCentavos)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: t(`${k}.actions`),
        enableHiding: false,
        cell: ({ row: { original: v } }) =>
          voucherState(v) === 'ended' ? null : (
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                aria-label={t(`${k}.editNamed`, { code: v.code })}
                onClick={() => setEditing(v)}
              >
                {t(`${k}.edit`)}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={toggle.isPending}
                aria-label={t(v.isActive ? `${k}.pauseNamed` : `${k}.resumeNamed`, {
                  code: v.code,
                })}
                onClick={() => toggle.mutate(v)}
              >
                {t(v.isActive ? `${k}.pause` : `${k}.resume`)}
              </Button>
            </div>
          ),
      },
    ],
    [t, locale, toggle],
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">{t(`${k}.intro`)}</p>
        <Button onClick={() => setEditing('new')}>
          <Plus /> {t(`${k}.add`)}
        </Button>
      </div>
      {done ? (
        <p role="status" className="rounded-md bg-accent-soft px-3 py-2 text-sm">
          {done}
        </p>
      ) : null}
      <FormError>
        {list.error ? errorText(list.error) : toggle.error ? errorText(toggle.error) : null}
      </FormError>
      <DataTable
        caption={t(`${k}.caption`)}
        columns={columns}
        data={list.data?.items ?? []}
        getRowId={(v) => v.id}
        loading={list.isPending}
        hasNextPage={Boolean(list.data?.nextCursor)}
        hasPreviousPage={pages.hasPreviousPage}
        onNextPage={() => pages.next(list.data?.nextCursor ?? null)}
        onPreviousPage={pages.previous}
        filters={[
          {
            id: 'active',
            label: t('promotions.discounts.filter'),
            allLabel: t(`${k}.filters.all`),
            options: VOUCHER_FILTERS.filter((f) => f !== 'all').map((value) => ({
              value,
              label: t(`${k}.filters.${value}`),
            })),
            value: filter === 'all' ? null : filter,
            onChange: (v) => {
              setFilter(VOUCHER_FILTERS.find((f) => f === v) ?? 'all');
              pages.reset();
            },
          },
        ]}
        labels={{
          search: '',
          columns: t('promotions.discounts.columns'),
          exportCsv: '',
          previous: t('promotions.discounts.previous'),
          next: t('promotions.discounts.next'),
          noResults: t(filter === 'all' ? `${k}.empty` : `${k}.noMatch`),
          sortBy: (column) => t('promotions.discounts.sortBy', { column }),
        }}
      />
      {editing ? (
        <VoucherEditor
          storeId={storeId}
          editing={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(message) => {
            setEditing(null);
            setDone(message);
            void refresh();
          }}
        />
      ) : null}
    </div>
  );
}
