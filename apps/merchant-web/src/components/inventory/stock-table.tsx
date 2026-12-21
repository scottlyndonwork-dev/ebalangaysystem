'use client';
import { type InventoryFilters, queryKeys, useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import type { CursorPage, InventoryItem } from '@ebalangay/shared';
import { Button, type ColumnDef, DataTable, Dialog, useCursorPagination } from '@ebalangay/ui-web';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { FormError } from '@/components/code-form';
import { STOCK_ROWS_PER_PAGE, stockHistoryPath, unitKey, unitName } from '@/lib/inventory';
import { useErrorText } from '@/lib/use-error-text';
import { AlertForm, StockForm } from './stock-forms';
import { UnitCell } from './unit-cell';
import { useTableLabels } from './use-table-labels';

interface Editing {
  what: 'update' | 'alert';
  item: InventoryItem;
}

export function StockTable({
  storeId,
  initial,
}: {
  storeId: string;
  /** First page without filters. */
  initial: CursorPage<InventoryItem>;
}) {
  const { t } = useTranslation(['merchant', 'common']);
  const api = useApiClient();
  const qc = useQueryClient();
  const errorText = useErrorText();
  const pages = useCursorPagination();
  const [search, setSearch] = useState('');
  const [low, setLow] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const q = search.trim();
  const query: InventoryFilters = {
    limit: STOCK_ROWS_PER_PAGE,
    ...(q ? { q } : {}),
    ...(low ? { low } : {}),
    ...(pages.cursor ? { cursor: pages.cursor } : {}),
  };
  const filtered = Boolean(q) || low;
  const list = useQuery({
    queryKey: queryKeys.products.inventory(storeId, query),
    queryFn: ({ signal }) => api.inventory.list(storeId, query, signal),
    placeholderData: keepPreviousData,
    ...(filtered || pages.cursor ? {} : { initialData: initial }),
  });
  const items = list.data?.items ?? [];

  const saved = ({ what, item }: Editing) => {
    setEditing(null);
    setDone(t(`inventory.${what}.done`, { name: unitName(item) }));
    void qc.invalidateQueries({ queryKey: queryKeys.products.all() });
  };
  // Follows live changes; a row that leaves the page meanwhile stays as it was.
  const item = editing
    ? (items.find((i) => unitKey(i) === unitKey(editing.item)) ?? editing.item)
    : null;

  const columns = useMemo<ColumnDef<InventoryItem, unknown>[]>(() => {
    const edit = (next: Editing) => {
      setDone(null);
      setEditing(next);
    };
    return [
      {
        id: 'item',
        header: t('inventory.item'),
        cell: ({ row: { original: i } }) => (
          <UnitCell unit={i} details={[i.sku, i.isKey && t('inventory.levels.key')]} />
        ),
        enableHiding: false,
      },
      {
        id: 'stock',
        header: t('inventory.levels.stock'),
        cell: ({ row: { original: i } }) => (
          <span className="whitespace-nowrap tabular-nums">
            {i.stock.isSoldOut ? (
              <span className="text-danger">{t('inventory.levels.soldOut')}</span>
            ) : (
              i.stock.quantity
            )}
            {i.stock.isLow && !i.stock.isSoldOut ? (
              <span className="ml-1.5 rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium">
                {t('inventory.levels.isLow')}
              </span>
            ) : null}
          </span>
        ),
        enableHiding: false,
      },
      {
        id: 'alert',
        header: t('inventory.levels.alertAt'),
        cell: ({ row: { original: i } }) => (
          <Button
            variant="ghost"
            size="sm"
            className="-ml-3 border border-transparent tabular-nums hover:border-border"
            aria-label={t('inventory.levels.alertNamed', {
              name: unitName(i),
              level: i.stock.lowStockThreshold,
            })}
            onClick={() => edit({ what: 'alert', item: i })}
          >
            {i.stock.lowStockThreshold}
          </Button>
        ),
      },
      {
        id: 'forecast',
        header: t('inventory.levels.forecast'),
        cell: ({ row: { original: i } }) =>
          i.forecastTomorrow ? (
            <span className="tabular-nums">
              {i.forecastTomorrow.quantity}
              {i.variantId ? (
                <span className="ml-1.5 text-xs text-muted-foreground">
                  {t('inventory.levels.forecastWhole')}
                </span>
              ) : null}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">
              {t('inventory.levels.noForecast')}
            </span>
          ),
      },
      {
        id: 'actions',
        header: t('inventory.levels.actions'),
        cell: ({ row: { original: i } }) => (
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              aria-label={t('inventory.levels.updateNamed', { name: unitName(i) })}
              onClick={() => edit({ what: 'update', item: i })}
            >
              {t('inventory.levels.update')}
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link
                href={stockHistoryPath(storeId, i.productId)}
                aria-label={t('inventory.levels.historyNamed', { name: i.productName })}
              >
                {t('inventory.levels.history')}
              </Link>
            </Button>
          </div>
        ),
        enableHiding: false,
      },
    ];
  }, [t, storeId]);
  const labels = useTableLabels(
    t(filtered ? 'inventory.levels.noMatch' : 'inventory.levels.empty'),
  );
  const EditForm = editing?.what === 'alert' ? AlertForm : StockForm;

  return (
    <div className="flex flex-col gap-3">
      <FormError>{list.error ? errorText(list.error) : null}</FormError>
      <p role="status" className="text-sm text-primary empty:hidden">
        {done}
      </p>
      <DataTable
        caption={t('inventory.tabs.levels')}
        columns={columns}
        data={items}
        getRowId={unitKey}
        loading={list.isPending}
        hasNextPage={Boolean(list.data?.nextCursor)}
        hasPreviousPage={pages.hasPreviousPage}
        onNextPage={() => pages.next(list.data?.nextCursor ?? null)}
        onPreviousPage={pages.previous}
        search={search}
        onSearchChange={(text) => {
          setSearch(text);
          pages.reset();
        }}
        filters={[
          {
            id: 'level',
            label: t('inventory.levels.filter'),
            allLabel: t('inventory.levels.all'),
            options: [{ value: 'low', label: t('inventory.levels.low') }],
            value: low ? 'low' : null,
            onChange: (v) => {
              setLow(v === 'low');
              pages.reset();
            },
          },
        ]}
        labels={labels}
      />
      <p className="text-xs text-muted-foreground">{t('inventory.levels.forecastHint')}</p>
      {editing && item ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setEditing(null);
          }}
          title={unitName(item)}
          closeLabel={t('common:actions.close')}
        >
          <EditForm storeId={storeId} item={item} onSaved={() => saved(editing)} />
        </Dialog>
      ) : null}
    </div>
  );
}
