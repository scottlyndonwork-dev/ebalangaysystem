'use client';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  type AnalyticsPromo,
  type AnalyticsTopProduct,
  formatCentavos,
  PRICE_COMPARISON_MIN_STORES,
  type PriceComparison,
} from '@ebalangay/shared';
import { Card, Skeleton } from '@ebalangay/ui-web';
import type { ReactNode } from 'react';

export function Section({
  title,
  hint,
  children,
  aside,
  className,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
  aside?: ReactNode;
  className?: string;
}) {
  return (
    <Card className={`flex flex-col gap-3 p-4 ${className ?? ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <h2 className="font-semibold">{title}</h2>
          {hint ? <p className="text-sm text-muted-foreground">{hint}</p> : null}
        </div>
        {aside}
      </div>
      {children}
    </Card>
  );
}

interface Column<T> {
  header: string;
  cell: (row: T) => ReactNode;
  numeric?: boolean;
}

function SimpleTable<T>({
  rows,
  columns,
  rowKey,
  empty,
}: {
  rows: readonly T[];
  columns: readonly Column<T>[];
  rowKey: (row: T, index: number) => string;
  empty: string;
}) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-muted-foreground">
            {columns.map((c) => (
              <th
                key={c.header}
                scope="col"
                className={`py-2 pr-3 font-normal ${c.numeric ? 'text-right' : ''}`}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={rowKey(r, i)} className="border-b last:border-0">
              {columns.map((c) => (
                <td
                  key={c.header}
                  className={`py-2 pr-3 ${c.numeric ? 'text-right tabular-nums' : ''}`}
                >
                  {c.cell(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function TopProducts({
  title,
  rows,
}: {
  title: string;
  rows: readonly AnalyticsTopProduct[];
}) {
  const { t } = useTranslation('merchant');
  const k = 'analytics.top';
  return (
    <Section title={title}>
      <SimpleTable
        rows={rows}
        rowKey={(r, i) => r.productId ?? `deleted-${i}`}
        empty={t(`${k}.empty`)}
        columns={[
          {
            header: t(`${k}.product`),
            cell: (r) => (r.productId ? r.name : t(`${k}.deleted`, { name: r.name })),
          },
          { header: t(`${k}.quantity`), cell: (r) => r.quantity, numeric: true },
          {
            header: t(`${k}.revenue`),
            cell: (r) => formatCentavos(r.revenueCentavos),
            numeric: true,
          },
        ]}
      />
    </Section>
  );
}

export function PromoTable({ rows }: { rows: readonly AnalyticsPromo[] }) {
  const { t } = useTranslation('merchant');
  const k = 'analytics.promos';
  return (
    <Section title={t(`${k}.title`)} hint={t(`${k}.hint`)}>
      <SimpleTable
        rows={rows}
        rowKey={(r) => `${r.kind}:${r.id}`}
        empty={t(`${k}.empty`)}
        columns={[
          { header: t(`${k}.name`), cell: (r) => r.name },
          { header: t(`${k}.kind`), cell: (r) => t(`${k}.kinds.${r.kind}`) },
          { header: t(`${k}.orders`), cell: (r) => r.orders, numeric: true },
          {
            header: t(`${k}.discount`),
            cell: (r) => formatCentavos(r.discountCentavos),
            numeric: true,
          },
          {
            header: t(`${k}.revenue`),
            cell: (r) => formatCentavos(r.revenueCentavos),
            numeric: true,
          },
        ]}
      />
    </Section>
  );
}

const money = (c: number | null) => (c === null ? '' : formatCentavos(c));

export function PriceComparisonTable({
  data,
  loading,
  failed,
  hasProducts,
}: {
  data: PriceComparison | undefined;
  loading: boolean;
  failed: boolean;
  hasProducts: boolean;
}) {
  const { t } = useTranslation('merchant');
  const k = 'analytics.prices';
  let body: ReactNode;
  if (!hasProducts) body = <p className="text-sm text-muted-foreground">{t(`${k}.empty`)}</p>;
  else if (failed) body = <p className="text-sm text-danger">{t(`${k}.failed`)}</p>;
  else if (loading || !data) body = <Skeleton className="h-24 w-full" />;
  else
    body = (
      <SimpleTable
        rows={data.items}
        rowKey={(r) => r.productId}
        empty={t(`${k}.empty`)}
        columns={[
          { header: t(`${k}.product`), cell: (r) => r.name },
          {
            header: t(`${k}.yours`),
            cell: (r) => formatCentavos(r.yourPriceCentavos),
            numeric: true,
          },
          {
            header: t(`${k}.low`),
            cell: (r) =>
              r.stores === null ? (
                <span className="text-muted-foreground">{t(`${k}.notEnough`)}</span>
              ) : (
                money(r.minCentavos)
              ),
            numeric: true,
          },
          { header: t(`${k}.median`), cell: (r) => money(r.medianCentavos), numeric: true },
          { header: t(`${k}.high`), cell: (r) => money(r.maxCentavos), numeric: true },
          { header: t(`${k}.stores`), cell: (r) => r.stores ?? '', numeric: true },
        ]}
      />
    );
  return (
    <Section title={t(`${k}.title`)} hint={t(`${k}.hint`, { min: PRICE_COMPARISON_MIN_STORES })}>
      {body}
    </Section>
  );
}

/** Stands in for the AI weekly summary until the AI phase ships it. */
export function WeeklySummaryCard() {
  const { t } = useTranslation('merchant');
  return (
    <Section
      title={t('analytics.ai.title')}
      aside={
        <span className="rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold text-accent">
          {t('analytics.ai.soon')}
        </span>
      }
    >
      <p className="text-sm text-muted-foreground">{t('analytics.ai.body')}</p>
    </Section>
  );
}
