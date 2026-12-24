'use client';
import { type DiscountFilters, queryKeys, useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import { type CursorPage, type Discount, formatCentavos } from '@ebalangay/shared';
import { Button, type ColumnDef, cn, DataTable, useCursorPagination } from '@ebalangay/ui-web';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { ActionDialog } from '@/components/action-dialog';
import { FormError } from '@/components/code-form';
import {
  canChange,
  DISCOUNT_FILTERS,
  type DiscountFilter,
  DISCOUNTS_PER_PAGE,
} from '@/lib/discounts';
import { formatDateTime } from '@/lib/format';
import { useErrorText } from '@/lib/use-error-text';
import { DiscountEditor } from './discount-editor';

const STATUS_STYLE: Record<Discount['status'], string> = {
  live: 'bg-accent-soft text-accent',
  scheduled: 'bg-muted',
  ended: 'bg-muted text-muted-foreground',
  cancelled: 'bg-danger-soft text-danger',
};

export function DiscountsTable({
  storeId,
  locale,
  initial,
}: {
  storeId: string;
  locale: Locale;
  /** First page of all discounts. */
  initial: CursorPage<Discount>;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const qc = useQueryClient();
  const errorText = useErrorText();
  const pages = useCursorPagination();
  const [filter, setFilter] = useState<DiscountFilter>('all');
  /** null = closed; 'new' = creating. */
  const [editing, setEditing] = useState<Discount | 'new' | null>(null);
  const [stopping, setStopping] = useState<Discount | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const k = 'promotions.discounts';

  const query: DiscountFilters = {
    limit: DISCOUNTS_PER_PAGE,
    ...(filter === 'all' ? {} : { status: filter }),
    ...(pages.cursor ? { cursor: pages.cursor } : {}),
  };
  const list = useQuery({
    queryKey: queryKeys.merchants.discounts(storeId, query),
    queryFn: ({ signal }) => api.discounts.list(storeId, query, signal),
    placeholderData: keepPreviousData,
    ...(filter === 'all' && !pages.cursor ? { initialData: initial } : {}),
  });
  const refresh = () =>
    qc.invalidateQueries({ queryKey: queryKeys.merchants.discounts(storeId).slice(0, -1) });

  const stop = useMutation({
    mutationFn: (d: Discount) => api.discounts.end(storeId, d.id),
    onSuccess: (d) => {
      setStopping(null);
      setDone(t(d.status === 'cancelled' ? `${k}.cancelDone` : `${k}.endDone`, { name: d.name }));
      void refresh();
    },
  });

  const columns = useMemo<ColumnDef<Discount, unknown>[]>(
    () => [
      {
        id: 'name',
        header: t(`${k}.name`),
        cell: ({ row: { original: d } }) => (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium">{d.name}</span>
            <span
              className={cn('rounded-full px-2 py-0.5 text-xs font-medium', STATUS_STYLE[d.status])}
            >
              {t(`${k}.status.${d.status}`)}
            </span>
          </div>
        ),
        enableHiding: false,
      },
      {
        id: 'value',
        header: t(`${k}.value`),
        cell: ({ row: { original: d } }) => (
          <span className="whitespace-nowrap">
            {d.percentBps !== null
              ? t(`${k}.percentOff`, { percent: d.percentBps / 100 })
              : t(`${k}.amountOff`, { amount: formatCentavos(d.amountCentavos ?? 0) })}
          </span>
        ),
      },
      {
        id: 'appliesTo',
        header: t(`${k}.appliesTo`),
        cell: ({ row: { original: d } }) =>
          d.scope === 'store' ? (
            t(`${k}.everyItem`)
          ) : (
            <span title={d.products.map((p) => p.name).join(', ')}>
              {t(`${k}.items`, { count: d.productIds.length })}
            </span>
          ),
      },
      {
        id: 'schedule',
        header: t(`${k}.schedule`),
        cell: ({ row: { original: d } }) => (
          <span className="whitespace-nowrap">
            {t(`${k}.window`, {
              start: formatDateTime(d.startsAt, locale),
              end: formatDateTime(d.endsAt, locale),
            })}
          </span>
        ),
      },
      {
        id: 'orders',
        header: t(`${k}.orders`),
        cell: ({ row }) => <span className="tabular-nums">{row.original.stats.orders}</span>,
      },
      {
        id: 'units',
        header: t(`${k}.units`),
        cell: ({ row }) => <span className="tabular-nums">{row.original.stats.units}</span>,
      },
      {
        id: 'saved',
        header: t(`${k}.saved`),
        cell: ({ row }) => (
          <span className="whitespace-nowrap tabular-nums">
            {formatCentavos(row.original.stats.savedCentavos)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: t(`${k}.actions`),
        enableHiding: false,
        cell: ({ row: { original: d } }) =>
          canChange(d.status) ? (
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                aria-label={t(`${k}.editNamed`, { name: d.name })}
                onClick={() => setEditing(d)}
              >
                {t(`${k}.edit`)}
              </Button>
              <Button
                size="sm"
                variant="outline"
                aria-label={t(d.status === 'live' ? `${k}.endNamed` : `${k}.cancelNamed`, {
                  name: d.name,
                })}
                onClick={() => setStopping(d)}
              >
                {t(d.status === 'live' ? `${k}.end` : `${k}.cancel`)}
              </Button>
            </div>
          ) : null,
      },
    ],
    [t, locale],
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
      <FormError>{list.error ? errorText(list.error) : null}</FormError>
      <DataTable
        caption={t(`${k}.caption`)}
        columns={columns}
        data={list.data?.items ?? []}
        getRowId={(d) => d.id}
        loading={list.isPending}
        hasNextPage={Boolean(list.data?.nextCursor)}
        hasPreviousPage={pages.hasPreviousPage}
        onNextPage={() => pages.next(list.data?.nextCursor ?? null)}
        onPreviousPage={pages.previous}
        filters={[
          {
            id: 'status',
            label: t(`${k}.filter`),
            allLabel: t(`${k}.filters.all`),
            options: DISCOUNT_FILTERS.filter((f) => f !== 'all').map((value) => ({
              value,
              label: t(`${k}.filters.${value}`),
            })),
            value: filter === 'all' ? null : filter,
            onChange: (v) => {
              setFilter(DISCOUNT_FILTERS.find((f) => f === v) ?? 'all');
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
          noResults: t(filter === 'all' ? `${k}.empty` : `${k}.noMatch`),
          sortBy: (column) => t(`${k}.sortBy`, { column }),
        }}
      />
      {editing ? (
        <DiscountEditor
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
      {stopping ? (
        <ActionDialog
          open
          onOpenChange={(open) => {
            if (!open) setStopping(null);
          }}
          title={t(stopping.status === 'live' ? `${k}.endTitle` : `${k}.cancelTitle`, {
            name: stopping.name,
          })}
          submitLabel={t(stopping.status === 'live' ? `${k}.end` : `${k}.cancel`)}
          destructive
          busy={stop.isPending}
          error={stop.error ? errorText(stop.error) : null}
          onSubmit={() => stop.mutate(stopping)}
        >
          <p className="text-sm">
            {t(stopping.status === 'live' ? `${k}.endBody` : `${k}.cancelBody`)}
          </p>
        </ActionDialog>
      ) : null}
    </div>
  );
}
