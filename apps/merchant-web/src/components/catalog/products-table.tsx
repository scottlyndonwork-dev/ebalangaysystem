'use client';
import { type ProductFilters, queryKeys, useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import type { CursorPage, Product, ProductCategory } from '@ebalangay/shared';
import {
  type ColumnDef,
  DataTable,
  type DataTableFilter,
  type SortingState,
  useCursorPagination,
} from '@ebalangay/ui-web';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useState } from 'react';
import { FormError } from '@/components/code-form';
import { categoryOptions, PRODUCTS_PER_PAGE, sortParam } from '@/lib/catalog';
import { useErrorText } from '@/lib/use-error-text';
import { BulkBar, type BulkChange } from './bulk-bar';
import {
  AvailableCell,
  CategoryCell,
  NameCell,
  PriceCell,
  ProductTableContext,
  SelectAll,
  SelectOne,
  StockCell,
} from './product-cells';

const STATUSES = ['active', 'inactive', 'archived'] as const;
const STOCKS = ['in', 'low', 'out'] as const;
type Filters = Pick<ProductFilters, 'categoryId' | 'status' | 'stock' | 'q'>;
/** These take products out of the list, so the page being looked at may be gone afterwards. */
const REMOVES: readonly BulkChange['action'][] = ['archive', 'restore', 'delete'];

export function ProductsTable({
  storeId,
  initial,
  categories: initialCategories,
}: {
  storeId: string;
  /** First page without filters. */
  initial: CursorPage<Product>;
  categories: readonly ProductCategory[];
}) {
  const { t } = useTranslation(['merchant', 'common']);
  const api = useApiClient();
  const qc = useQueryClient();
  const errorText = useErrorText();
  const pages = useCursorPagination();
  const [filters, setFilters] = useState<Filters>({});
  const [sorting, setSorting] = useState<SortingState>([]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState<unknown>(null);
  const [done, setDone] = useState<string | null>(null);

  // Kept as typed for the search box, or it would fight the person over a trailing space.
  const q = filters.q?.trim() || undefined;
  const filtered = [filters.categoryId, filters.status, filters.stock, q].some(Boolean);
  const query: ProductFilters = {
    ...filters,
    q,
    sort: sortParam(sorting),
    limit: PRODUCTS_PER_PAGE,
    ...(pages.cursor ? { cursor: pages.cursor } : {}),
  };
  const untouched = !pages.cursor && !sorting.length && !filtered;
  const list = useQuery({
    queryKey: queryKeys.products.byMerchant(storeId, query),
    queryFn: ({ signal }) => api.products.list(storeId, query, signal),
    placeholderData: keepPreviousData,
    ...(untouched ? { initialData: initial } : {}),
  });
  const categories = useQuery({
    queryKey: queryKeys.products.categories(storeId),
    queryFn: ({ signal }) => api.categories.all(storeId, signal),
    initialData: [...initialCategories],
  });
  const options = useMemo(() => categoryOptions(categories.data), [categories.data]);
  const products = useMemo(() => list.data?.items ?? [], [list.data]);
  // A live update can take a selected product off the page.
  const chosen = products.filter((p) => selected.has(p.id)).map((p) => p.id);

  const refresh = useCallback(
    () => qc.invalidateQueries({ queryKey: queryKeys.products.all() }),
    [qc],
  );
  const bulk = useMutation({
    mutationFn: (change: BulkChange) => api.products.bulk(storeId, { ...change, ids: chosen }),
    onMutate: () => {
      setProblem(null);
      setDone(null);
    },
    onError: setProblem,
    onSuccess: ({ updated }, { action }) => {
      setDone(t('catalog.bulk.done', { count: updated }));
      setSelected(new Set());
      if (REMOVES.includes(action)) pages.reset();
    },
    onSettled: refresh,
  });

  /** Another list: start at its first page with nothing selected. */
  const startOver = () => {
    pages.reset();
    setSelected(new Set());
    setDone(null);
    setProblem(null);
  };
  const filterBy = (change: Filters) => {
    setFilters((f) => ({ ...f, ...change }));
    startOver();
  };

  // Must stay the same between renders; see ProductTableState.
  const columns = useMemo<ColumnDef<Product, unknown>[]>(
    () => [
      {
        id: 'select',
        header: () => <SelectAll />,
        cell: ({ row }) => <SelectOne product={row.original} />,
        enableHiding: false,
        enableSorting: false,
      },
      {
        id: 'name',
        accessorKey: 'name',
        header: t('catalog.products.name'),
        cell: ({ row }) => <NameCell product={row.original} />,
        enableHiding: false,
      },
      {
        id: 'category',
        header: t('catalog.products.category'),
        cell: ({ row }) => <CategoryCell product={row.original} />,
      },
      {
        id: 'price',
        accessorKey: 'basePriceCentavos',
        header: t('catalog.products.price'),
        cell: ({ row }) => <PriceCell product={row.original} />,
        sortDescFirst: false,
      },
      {
        id: 'stock',
        header: t('catalog.products.stock'),
        cell: ({ row }) => <StockCell product={row.original} />,
      },
      {
        id: 'available',
        header: t('catalog.products.available'),
        cell: ({ row }) => <AvailableCell product={row.original} />,
      },
    ],
    [t],
  );

  const tableFilters: DataTableFilter[] = [
    {
      id: 'category',
      label: t('catalog.products.category'),
      allLabel: t('catalog.filters.anyCategory'),
      options,
      value: filters.categoryId ?? null,
      onChange: (v) => filterBy({ categoryId: v ?? undefined }),
    },
    {
      id: 'status',
      label: t('catalog.filters.status'),
      allLabel: t('catalog.filters.anyStatus'),
      options: STATUSES.map((value) => ({ value, label: t(`catalog.filters.${value}`) })),
      value: filters.status ?? null,
      onChange: (v) => filterBy({ status: STATUSES.find((s) => s === v) }),
    },
    {
      id: 'stock',
      label: t('catalog.products.stock'),
      allLabel: t('catalog.filters.anyStock'),
      options: STOCKS.map((value) => ({ value, label: t(`catalog.filters.${value}`) })),
      value: filters.stock ?? null,
      onChange: (v) => filterBy({ stock: STOCKS.find((s) => s === v) }),
    },
  ];

  const error = problem ?? list.error;
  return (
    <ProductTableContext
      value={{
        products,
        selected,
        select: (ids, on) => {
          setDone(null);
          setSelected((s) => {
            const next = new Set(s);
            for (const id of ids) {
              if (on) next.add(id);
              else next.delete(id);
            }
            return next;
          });
        },
        categoryNames: new Map(options.map((o) => [o.value, o.label])),
        report: setProblem,
        refresh,
      }}
    >
      <div className="flex flex-col gap-3">
        <FormError>{error ? errorText(error) : null}</FormError>
        <BulkBar
          count={chosen.length}
          archived={filters.status === 'archived'}
          categories={options}
          busy={bulk.isPending}
          onChange={async (change) => {
            // Failures are shown above; the dialogs only need to know that it is over.
            await bulk.mutateAsync(change).catch(() => undefined);
          }}
        />
        <p role="status" className="text-sm text-primary empty:hidden">
          {done}
        </p>
        <DataTable
          caption={t('catalog.tabs.products')}
          columns={columns}
          data={products}
          getRowId={(p) => p.id}
          loading={list.isPending}
          hasNextPage={Boolean(list.data?.nextCursor)}
          hasPreviousPage={pages.hasPreviousPage}
          onNextPage={() => {
            setSelected(new Set());
            pages.next(list.data?.nextCursor ?? null);
          }}
          onPreviousPage={() => {
            setSelected(new Set());
            pages.previous();
          }}
          sorting={sorting}
          onSortingChange={(next) => {
            setSorting(next);
            startOver();
          }}
          search={filters.q ?? ''}
          onSearchChange={(text) => filterBy({ q: text })}
          filters={tableFilters}
          labels={{
            search: t('catalog.products.search'),
            columns: t('catalog.table.columns'),
            exportCsv: t('catalog.table.export'),
            previous: t('catalog.table.previous'),
            next: t('catalog.table.next'),
            noResults: t(filtered ? 'catalog.products.noMatch' : 'catalog.products.empty'),
            sortBy: (column) => t('catalog.table.sortBy', { column }),
          }}
        />
      </div>
    </ProductTableContext>
  );
}
