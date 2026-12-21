'use client';
import { type ProductFilters, queryKeys, useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import { type CursorPage, formatCentavos, type Product } from '@ebalangay/shared';
import { Button, type ColumnDef, DataTable, Dialog, useCursorPagination } from '@ebalangay/ui-web';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { FormError } from '@/components/code-form';
import { UnitCell } from '@/components/inventory/unit-cell';
import { useTableLabels } from '@/components/inventory/use-table-labels';
import { priceRange } from '@/lib/catalog';
import { useErrorText } from '@/lib/use-error-text';
import { tierGroups, WHOLESALE_ROWS_PER_PAGE } from '@/lib/wholesale';
import { PricesForm } from './prices-form';

/** Which products are sold wholesale, to whom and at what prices. */
export function WholesaleProducts({
  storeId,
  initial,
}: {
  storeId: string;
  /** First page without filters. */
  initial: CursorPage<Product>;
}) {
  const { t } = useTranslation(['merchant', 'common']);
  const api = useApiClient();
  const qc = useQueryClient();
  const errorText = useErrorText();
  const pages = useCursorPagination();
  const [search, setSearch] = useState('');
  const [wholesale, setWholesale] = useState<boolean | null>(null);
  const [editing, setEditing] = useState<Product | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const q = search.trim();
  const query: ProductFilters = {
    limit: WHOLESALE_ROWS_PER_PAGE,
    ...(q ? { q } : {}),
    ...(wholesale === null ? {} : { wholesale }),
    ...(pages.cursor ? { cursor: pages.cursor } : {}),
  };
  const filtered = Boolean(q) || wholesale !== null;
  const list = useQuery({
    queryKey: queryKeys.products.byMerchant(storeId, query),
    queryFn: ({ signal }) => api.products.list(storeId, query, signal),
    placeholderData: keepPreviousData,
    ...(filtered || pages.cursor ? {} : { initialData: initial }),
  });

  const columns = useMemo<ColumnDef<Product, unknown>[]>(
    () => [
      {
        id: 'item',
        header: t('inventory.item'),
        cell: ({ row: { original: p } }) => (
          <UnitCell unit={{ productName: p.name, variantName: null }} details={[p.sku]} />
        ),
        enableHiding: false,
      },
      {
        id: 'regular',
        header: t('wholesale.products.regular'),
        cell: ({ row }) => <RegularPrice product={row.original} />,
      },
      {
        id: 'prices',
        header: t('wholesale.products.prices'),
        cell: ({ row }) => <SavedPrices product={row.original} />,
        enableHiding: false,
      },
      {
        id: 'buyers',
        header: t('wholesale.products.buyers'),
        cell: ({ row }) =>
          t(
            row.original.isWholesaleOnly
              ? 'wholesale.products.onlyBuyers'
              : 'wholesale.products.everyone',
          ),
      },
      {
        id: 'actions',
        header: t('wholesale.products.actions'),
        cell: ({ row: { original: p } }) => (
          <Button
            variant="outline"
            size="sm"
            aria-label={t('wholesale.products.editNamed', { name: p.name })}
            onClick={() => {
              setDone(null);
              setEditing(p);
            }}
          >
            {t('wholesale.products.edit')}
          </Button>
        ),
        enableHiding: false,
      },
    ],
    [t],
  );
  const labels = useTableLabels(
    t(filtered ? 'wholesale.products.noMatch' : 'wholesale.products.empty'),
  );

  return (
    <div className="flex flex-col gap-3">
      <p className="max-w-3xl text-sm text-muted-foreground">{t('wholesale.products.hint')}</p>
      <FormError>{list.error ? errorText(list.error) : null}</FormError>
      <p role="status" className="text-sm text-primary empty:hidden">
        {done}
      </p>
      <DataTable
        caption={t('wholesale.tabs.products')}
        columns={columns}
        data={list.data?.items ?? []}
        getRowId={(p) => p.id}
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
            id: 'wholesale',
            label: t('wholesale.products.filter'),
            allLabel: t('wholesale.products.all'),
            options: (['on', 'off'] as const).map((value) => ({
              value,
              label: t(`wholesale.products.${value}`),
            })),
            value: wholesale === null ? null : wholesale ? 'on' : 'off',
            onChange: (v) => {
              setWholesale(v === null ? null : v === 'on');
              pages.reset();
            },
          },
        ]}
        labels={labels}
      />
      {editing ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setEditing(null);
          }}
          title={editing.name}
          closeLabel={t('common:actions.close')}
        >
          {/* Keeps the version it was opened with, so another person's change is never lost. */}
          <PricesForm
            product={editing}
            onSaved={() => {
              setDone(t('wholesale.products.done', { name: editing.name }));
              setEditing(null);
            }}
            onSettled={() => void qc.invalidateQueries({ queryKey: queryKeys.products.all() })}
          />
        </Dialog>
      ) : null}
    </div>
  );
}

function RegularPrice({ product }: { product: Product }) {
  const { min, max } = priceRange(product);
  return (
    <span className="whitespace-nowrap tabular-nums">
      {min === max ? formatCentavos(min) : `${formatCentavos(min)} – ${formatCentavos(max)}`}
    </span>
  );
}

function SavedPrices({ product }: { product: Product }) {
  const { t } = useTranslation('merchant');
  if (!product.wholesaleEnabled) {
    return <span className="text-muted-foreground">{t('wholesale.products.off')}</span>;
  }
  const groups = tierGroups(product);
  if (!groups.length) return t('wholesale.products.noPrices');
  return (
    <ul className="flex min-w-44 flex-col gap-1">
      {groups.map((g) => (
        <li key={g.variantId}>
          {g.variantName ? (
            <span className="text-xs text-muted-foreground">{g.variantName}</span>
          ) : null}
          {g.tiers.map((tier) => (
            <p key={tier.minQuantity} className="whitespace-nowrap tabular-nums">
              {t('wholesale.products.tier', {
                quantity: tier.minQuantity,
                price: formatCentavos(tier.unitPriceCentavos),
              })}
            </p>
          ))}
        </li>
      ))}
    </ul>
  );
}
