'use client';
import { type FlashSaleFilters, queryKeys, useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import { type CursorPage, formatCentavos, type MerchantFlashSale } from '@ebalangay/shared';
import { Button, type ColumnDef, DataTable, useCursorPagination } from '@ebalangay/ui-web';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { ActionDialog } from '@/components/action-dialog';
import { FormError } from '@/components/code-form';
import { isOpen, SALE_FILTERS, type SaleFilter, SALES_PER_PAGE } from '@/lib/flash-sales';
import { formatDateTime } from '@/lib/format';
import { useErrorText } from '@/lib/use-error-text';
import { FlashSaleEditor } from './flash-sale-editor';
import { SaleItemsDialog } from './sale-items-dialog';
import { SaleCountdown, SaleStatus } from './sale-status';

/** The store's own flash sales. */
export function FlashSalesTable({
  storeId,
  locale,
  initial,
}: {
  storeId: string;
  locale: Locale;
  initial: CursorPage<MerchantFlashSale>;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const qc = useQueryClient();
  const errorText = useErrorText();
  const pages = useCursorPagination();
  const [filter, setFilter] = useState<SaleFilter>('all');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<MerchantFlashSale | null>(null);
  const [stopping, setStopping] = useState<MerchantFlashSale | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const k = 'promotions.flashSales';

  const query: FlashSaleFilters = {
    scope: 'own',
    limit: SALES_PER_PAGE,
    ...(filter === 'all' ? {} : { status: filter }),
    ...(pages.cursor ? { cursor: pages.cursor } : {}),
  };
  const list = useQuery({
    queryKey: queryKeys.merchants.flashSales(storeId, query),
    queryFn: ({ signal }) => api.flashSales.list(storeId, query, signal),
    placeholderData: keepPreviousData,
    ...(filter === 'all' && !pages.cursor ? { initialData: initial } : {}),
  });
  const refresh = () =>
    qc.invalidateQueries({ queryKey: queryKeys.merchants.flashSales(storeId).slice(0, -1) });
  const saved = (message: string) => {
    setCreating(false);
    setEditing(null);
    setDone(message);
    void refresh();
  };

  const stop = useMutation({
    mutationFn: (s: MerchantFlashSale) => api.flashSales.end(storeId, s.id),
    onSuccess: (s) => {
      setStopping(null);
      setDone(
        t(
          s.status === 'cancelled'
            ? 'promotions.discounts.cancelDone'
            : 'promotions.discounts.endDone',
          {
            name: s.name,
          },
        ),
      );
      void refresh();
    },
  });

  const columns = useMemo<ColumnDef<MerchantFlashSale, unknown>[]>(
    () => [
      {
        id: 'name',
        header: t(`${k}.name`),
        enableHiding: false,
        cell: ({ row: { original: s } }) => (
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium">{s.name}</span>
              <SaleStatus status={s.status} />
            </div>
            <span className="text-xs text-muted-foreground">
              <SaleCountdown sale={s} />
            </span>
          </div>
        ),
      },
      {
        id: 'value',
        header: t(`${k}.value`),
        cell: ({ row: { original: s } }) =>
          s.items ? (
            <span className="whitespace-nowrap">
              {t('promotions.discounts.percentOff', { percent: s.items.discountBps / 100 })}
            </span>
          ) : null,
      },
      {
        id: 'items',
        header: t('promotions.discounts.appliesTo'),
        cell: ({ row: { original: s } }) =>
          s.items ? (
            <span title={s.items.products.map((p) => p.name).join(', ')}>
              {t('promotions.discounts.items', { count: s.items.productIds.length })}
            </span>
          ) : null,
      },
      {
        id: 'schedule',
        header: t('promotions.discounts.schedule'),
        cell: ({ row: { original: s } }) => (
          <span className="whitespace-nowrap">
            {t('promotions.discounts.window', {
              start: formatDateTime(s.startsAt, locale),
              end: formatDateTime(s.endsAt, locale),
            })}
          </span>
        ),
      },
      {
        id: 'orders',
        header: t('promotions.discounts.orders'),
        cell: ({ row }) => <span className="tabular-nums">{row.original.stats.orders}</span>,
      },
      {
        id: 'units',
        header: t('promotions.discounts.units'),
        cell: ({ row }) => <span className="tabular-nums">{row.original.stats.units}</span>,
      },
      {
        id: 'saved',
        header: t('promotions.discounts.saved'),
        cell: ({ row }) => (
          <span className="whitespace-nowrap tabular-nums">
            {formatCentavos(row.original.stats.savedCentavos)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: t('promotions.discounts.actions'),
        enableHiding: false,
        cell: ({ row: { original: s } }) =>
          isOpen(s.status) ? (
            <div className="flex gap-2">
              {s.status === 'scheduled' ? (
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={t(`${k}.editItemsNamed`, { name: s.name })}
                  onClick={() => setEditing(s)}
                >
                  {t(`${k}.editItems`)}
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="outline"
                aria-label={t(
                  s.status === 'live'
                    ? 'promotions.discounts.endNamed'
                    : 'promotions.discounts.cancelNamed',
                  { name: s.name },
                )}
                onClick={() => setStopping(s)}
              >
                {t(
                  s.status === 'live' ? 'promotions.discounts.end' : 'promotions.discounts.cancel',
                )}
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
        <Button onClick={() => setCreating(true)}>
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
        getRowId={(s) => s.id}
        loading={list.isPending}
        hasNextPage={Boolean(list.data?.nextCursor)}
        hasPreviousPage={pages.hasPreviousPage}
        onNextPage={() => pages.next(list.data?.nextCursor ?? null)}
        onPreviousPage={pages.previous}
        filters={[
          {
            id: 'status',
            label: t('promotions.discounts.filter'),
            allLabel: t('promotions.discounts.filters.all'),
            options: SALE_FILTERS.filter((f) => f !== 'all').map((value) => ({
              value,
              label: t(`promotions.discounts.filters.${value}`),
            })),
            value: filter === 'all' ? null : filter,
            onChange: (v) => {
              setFilter(SALE_FILTERS.find((f) => f === v) ?? 'all');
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
      {creating ? (
        <FlashSaleEditor storeId={storeId} onClose={() => setCreating(false)} onSaved={saved} />
      ) : null}
      {editing ? (
        <SaleItemsDialog
          storeId={storeId}
          sale={editing}
          onClose={() => setEditing(null)}
          onSaved={saved}
        />
      ) : null}
      {stopping ? (
        <ActionDialog
          open
          onOpenChange={(open) => {
            if (!open) setStopping(null);
          }}
          title={t(
            stopping.status === 'live'
              ? 'promotions.discounts.endTitle'
              : 'promotions.discounts.cancelTitle',
            { name: stopping.name },
          )}
          submitLabel={t(
            stopping.status === 'live' ? 'promotions.discounts.end' : 'promotions.discounts.cancel',
          )}
          destructive
          busy={stop.isPending}
          error={stop.error ? errorText(stop.error) : null}
          onSubmit={() => stop.mutate(stopping)}
        >
          <p className="text-sm">
            {t(stopping.status === 'live' ? `${k}.endBody` : 'promotions.discounts.cancelBody')}
          </p>
        </ActionDialog>
      ) : null}
    </div>
  );
}
