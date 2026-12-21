'use client';
import { type MovementFilters, queryKeys, useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import type { CursorPage, StockMovement } from '@ebalangay/shared';
import { type ColumnDef, DataTable, useCursorPagination } from '@ebalangay/ui-web';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo } from 'react';
import { FormError } from '@/components/code-form';
import { formatDateTime } from '@/lib/format';
import { inventoryPath, signed, STOCK_ROWS_PER_PAGE, systemNote } from '@/lib/inventory';
import { useErrorText } from '@/lib/use-error-text';
import { UnitCell } from './unit-cell';
import { useTableLabels } from './use-table-labels';

/** Every stock change, newest first; of one product when `productId` is given. */
export function MovementsTable({
  storeId,
  productId,
  initial,
  locale,
}: {
  storeId: string;
  productId: string | null;
  initial: CursorPage<StockMovement>;
  locale: Locale;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const errorText = useErrorText();
  const pages = useCursorPagination();
  const query: MovementFilters = {
    limit: STOCK_ROWS_PER_PAGE,
    ...(productId ? { productId } : {}),
    ...(pages.cursor ? { cursor: pages.cursor } : {}),
  };
  const list = useQuery({
    queryKey: queryKeys.products.movements(storeId, query),
    queryFn: ({ signal }) => api.inventory.movements(storeId, query, signal),
    placeholderData: keepPreviousData,
    ...(pages.cursor ? {} : { initialData: initial }),
  });

  const columns = useMemo<ColumnDef<StockMovement, unknown>[]>(
    () => [
      {
        id: 'when',
        header: t('inventory.movements.when'),
        cell: ({ row: { original: m } }) => (
          <time dateTime={m.createdAt} className="whitespace-nowrap">
            {formatDateTime(m.createdAt, locale)}
          </time>
        ),
        enableHiding: false,
      },
      {
        id: 'item',
        header: t('inventory.item'),
        cell: ({ row }) => <UnitCell unit={row.original} />,
        enableHiding: false,
      },
      {
        id: 'change',
        header: t('inventory.movements.change'),
        cell: ({ row }) => (
          <span className="font-medium tabular-nums">{signed(row.original.delta)}</span>
        ),
        enableHiding: false,
      },
      {
        id: 'reason',
        header: t('inventory.movements.reason'),
        cell: ({ row }) => t(`inventory.reasons.${row.original.reason}`),
      },
      {
        id: 'by',
        header: t('inventory.movements.by'),
        cell: ({ row: { original: m } }) =>
          [m.orderCode && t('inventory.movements.order', { code: m.orderCode }), m.actorName]
            .filter(Boolean)
            .join(' · '),
      },
      {
        id: 'note',
        header: t('inventory.movements.note'),
        cell: ({ row: { original: m } }) => {
          const known = systemNote(m.note);
          return (
            <span className="break-words">
              {known ? t(`inventory.movements.notes.${known}`) : m.note}
            </span>
          );
        },
      },
    ],
    [t, locale],
  );
  const labels = useTableLabels(t('inventory.movements.empty'));

  return (
    <div className="flex flex-col gap-3">
      {productId ? (
        <p className="text-sm">
          {t('inventory.movements.onlyOne')}{' '}
          <Link href={inventoryPath(storeId, 'movements')} className="text-primary underline">
            {t('inventory.movements.showAll')}
          </Link>
        </p>
      ) : null}
      <FormError>{list.error ? errorText(list.error) : null}</FormError>
      <DataTable
        caption={t('inventory.tabs.movements')}
        columns={columns}
        data={list.data?.items ?? []}
        getRowId={(m) => m.id}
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
