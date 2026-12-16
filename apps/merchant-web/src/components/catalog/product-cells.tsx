'use client';
import { useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import { type Centavos, formatCentavos, type Product } from '@ebalangay/shared';
import { Button, Checkbox, cn, MoneyInput, Switch } from '@ebalangay/ui-web';
import { useMutation } from '@tanstack/react-query';
import { Package } from 'lucide-react';
import Link from 'next/link';
import { createContext, useContext, useRef, useState } from 'react';
import { priceRange, productPath, stockOf } from '@/lib/catalog';

/**
 * What the cells need from the table. It comes through context because a cell that is redefined
 * on every change would be thrown away by the table, along with a price being typed.
 */
export interface ProductTableState {
  products: readonly Product[];
  selected: ReadonlySet<string>;
  select: (ids: readonly string[], on: boolean) => void;
  categoryNames: ReadonlyMap<string, string>;
  /** Tells the person what went wrong; null clears it. */
  report: (error: unknown) => void;
  /** Fresh data; resolves once it is on screen. */
  refresh: () => Promise<void>;
}
export const ProductTableContext = createContext<ProductTableState | null>(null);

function useTable(): ProductTableState {
  const table = useContext(ProductTableContext);
  if (!table) throw new Error('Product cells must be inside the products table');
  return table;
}

export function SelectAll() {
  const { t } = useTranslation('merchant');
  const { products, selected, select } = useTable();
  const all = products.length > 0 && products.every((p) => selected.has(p.id));
  return (
    <Checkbox
      aria-label={t('catalog.products.selectAll')}
      checked={all}
      disabled={!products.length}
      onCheckedChange={(on) =>
        select(
          products.map((p) => p.id),
          on === true,
        )
      }
    />
  );
}

export function SelectOne({ product: p }: { product: Product }) {
  const { t } = useTranslation('merchant');
  const { selected, select } = useTable();
  return (
    <Checkbox
      aria-label={t('catalog.products.select', { name: p.name })}
      checked={selected.has(p.id)}
      onCheckedChange={(on) => select([p.id], on === true)}
    />
  );
}

export function NameCell({ product: p }: { product: Product }) {
  const { t } = useTranslation('merchant');
  const photo = p.images[0];
  const marks = [
    p.isFeatured && t('catalog.products.featured'),
    p.isKey && t('catalog.products.key'),
    p.isWholesaleOnly
      ? t('catalog.products.wholesaleOnly')
      : p.wholesaleEnabled && t('catalog.products.wholesale'),
  ].filter(Boolean);
  return (
    <div className="flex min-w-52 items-center gap-3">
      {photo ? (
        // Already small and on the CDN, whose host differs per environment: no next/image.
        <img src={photo.thumbUrl} alt="" className="size-10 shrink-0 rounded-md object-cover" />
      ) : (
        <span
          aria-hidden
          className="flex size-10 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"
        >
          <Package className="size-5" />
        </span>
      )}
      <div className="min-w-0">
        <Link
          href={productPath(p.merchantId, p.id)}
          className="break-words font-medium hover:underline"
        >
          {p.name}
        </Link>
        {p.sku || marks.length ? (
          <p className="text-xs text-muted-foreground">
            {[p.sku, ...marks].filter(Boolean).join(' · ')}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function CategoryCell({ product: p }: { product: Product }) {
  const { t } = useTranslation('merchant');
  const { categoryNames } = useTable();
  const name = p.categoryId ? categoryNames.get(p.categoryId) : undefined;
  return (
    <span className={cn('whitespace-nowrap', !name && 'text-muted-foreground')}>
      {name ?? t('catalog.products.noCategory')}
    </span>
  );
}

export function StockCell({ product: p }: { product: Product }) {
  const { t } = useTranslation('merchant');
  const { state, quantity } = stockOf(p);
  if (state === 'untracked') {
    return (
      <span className="whitespace-nowrap text-muted-foreground">
        {t('catalog.products.untracked')}
      </span>
    );
  }
  if (state === 'out') {
    return <span className="whitespace-nowrap text-danger">{t('catalog.products.soldOut')}</span>;
  }
  return (
    <span className="whitespace-nowrap tabular-nums">
      {quantity}
      {state === 'low' ? (
        <span className="ml-1.5 rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium">
          {t('catalog.products.low')}
        </span>
      ) : null}
    </span>
  );
}

export function AvailableCell({ product: p }: { product: Product }) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const { report, refresh } = useTable();
  const change = useMutation({
    mutationFn: (isAvailable: boolean) =>
      api.products.update(p.merchantId, p.id, { version: p.version, isAvailable }),
    onMutate: () => report(null),
    onError: report,
    // Also after a failure: someone else may have changed the product.
    onSettled: refresh,
  });
  return (
    <Switch
      aria-label={t('catalog.products.availableFor', { name: p.name })}
      // Shows the choice at once, and the truth again when the new data is in.
      checked={change.isPending ? change.variables : p.isAvailable}
      disabled={p.isArchived || change.isPending}
      onCheckedChange={(on) => change.mutate(on)}
    />
  );
}

export function PriceCell({ product: p }: { product: Product }) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const { report, refresh } = useTable();
  const [draft, setDraft] = useState<Centavos | null>(null);
  const [editing, setEditing] = useState(false);
  // After Enter or Escape the keyboard goes back to the price; after a click elsewhere it doesn't.
  const [refocus, setRefocus] = useState(false);
  const closed = useRef(false);
  const change = useMutation({
    mutationFn: (basePriceCentavos: Centavos) =>
      api.products.update(p.merchantId, p.id, { version: p.version, basePriceCentavos }),
    onMutate: () => report(null),
    onError: report,
    onSettled: refresh,
  });

  const { min, max } = priceRange(p);
  if (p.variants.length || p.isArchived) {
    return (
      <span className="whitespace-nowrap tabular-nums">
        {min === max ? formatCentavos(min) : `${formatCentavos(min)} – ${formatCentavos(max)}`}
      </span>
    );
  }

  const close = (save: boolean, byKeyboard: boolean) => {
    // Taking the box away also takes the focus from it, which would close it a second time.
    if (closed.current) return;
    closed.current = true;
    setEditing(false);
    setRefocus(byKeyboard);
    if (save && draft !== null && draft !== p.basePriceCentavos) change.mutate(draft);
  };
  if (editing) {
    return (
      <MoneyInput
        autoFocus
        aria-label={t('catalog.products.priceFor', { name: p.name })}
        value={draft}
        onChange={setDraft}
        onFocus={(e) => e.target.select()}
        onBlur={() => close(true, false)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') close(true, true);
          if (e.key === 'Escape') close(false, true);
        }}
        className="w-32"
      />
    );
  }
  const shown = change.isPending ? change.variables : p.basePriceCentavos;
  return (
    <span className="flex items-center gap-2 whitespace-nowrap">
      <Button
        variant="ghost"
        size="sm"
        autoFocus={refocus}
        className="-ml-3 border border-transparent tabular-nums hover:border-border"
        aria-label={t('catalog.products.editPrice', { name: p.name, price: formatCentavos(shown) })}
        title={t('catalog.products.editPriceHint')}
        disabled={change.isPending}
        onClick={() => {
          closed.current = false;
          setDraft(p.basePriceCentavos);
          setEditing(true);
        }}
      >
        {formatCentavos(shown)}
      </Button>
      {p.compareAtPriceCentavos !== null ? (
        <s className="text-xs tabular-nums text-muted-foreground">
          {formatCentavos(p.compareAtPriceCentavos)}
        </s>
      ) : null}
    </span>
  );
}
