'use client';
import { queryKeys, useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  type AnalyticsGranularity,
  type AnalyticsKpi,
  formatCentavos,
  MAX_ANALYTICS_DAYS,
  MAX_PRICE_COMPARISON_PRODUCTS,
  type MerchantAnalytics,
} from '@ebalangay/shared';
import {
  BarChart,
  Button,
  type DateRange,
  DateRangePicker,
  Heatmap,
  Label,
  LineChart,
  Select,
  StatCard,
  Switch,
} from '@ebalangay/ui-web';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useMemo, useState } from 'react';
import { FormError } from '@/components/code-form';
import {
  ANALYTICS_PRESETS,
  addDays,
  comparableProductIds,
  compareSeries,
  type DayRange,
  dateKeyOf,
  dateOfKey,
  exportFileName,
  formatBps,
  peakGrid,
  percentChange,
  presetRange,
} from '@/lib/analytics';
import { formatDate, formatDay, formatWeekday } from '@/lib/format';
import {
  PriceComparisonTable,
  PromoTable,
  Section,
  TopProducts,
  WeeklySummaryCard,
} from './analytics-tables';

const HOURS = Array.from({ length: 24 }, (_, h) => String(h));
const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
/** Best sellers sent to the price check; the API takes up to MAX_PRICE_COMPARISON_PRODUCTS. */
const PRICE_CHECK_PRODUCTS = Math.min(10, MAX_PRICE_COMPARISON_PRODUCTS);

/** Rates change in percentage points: 5% -> 8% shows +3.0, not +60. */
const pointsChange = (current: number, previous: number) => (current - previous) / 100;

/** The store's sales dashboard: today, a chosen range against the one before, and exports. */
export function AnalyticsDashboard({
  storeId,
  locale,
  initial,
  showWholesale,
}: {
  storeId: string;
  locale: Locale;
  initial: MerchantAnalytics;
  showWholesale: boolean;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const k = 'analytics';
  const today = initial.today.date;

  const [range, setRange] = useState<DayRange>({
    from: initial.range.from,
    to: initial.range.to,
  });
  const [picked, setPicked] = useState<DateRange | undefined>({
    from: dateOfKey(initial.range.from),
    to: dateOfKey(initial.range.to),
  });
  const [granularity, setGranularity] = useState<AnalyticsGranularity>(initial.range.granularity);
  const [compare, setCompare] = useState(true);
  const [exporting, setExporting] = useState<'csv' | 'pdf' | null>(null);
  const [exportError, setExportError] = useState(false);

  const filters = { from: range.from, to: range.to, granularity };
  const isInitial =
    range.from === initial.range.from &&
    range.to === initial.range.to &&
    granularity === initial.range.granularity;
  const query = useQuery({
    queryKey: queryKeys.merchants.analytics(storeId, filters),
    queryFn: ({ signal }) => api.merchantAnalytics.get(storeId, filters, signal),
    initialData: isInitial ? initial : undefined,
    placeholderData: keepPreviousData,
  });
  const data = query.data ?? initial;
  const busy = query.isFetching && query.isPlaceholderData;

  const productIds = useMemo(() => comparableProductIds(data, PRICE_CHECK_PRODUCTS), [data]);
  const prices = useQuery({
    queryKey: queryKeys.merchants.priceComparison(storeId, productIds),
    queryFn: ({ signal }) => api.merchantAnalytics.priceComparison(storeId, productIds, signal),
    enabled: productIds.length > 0,
    staleTime: 10 * 60_000,
  });

  function pickRange(next: DateRange | undefined) {
    setPicked(next);
    if (!next?.from || !next.to) return;
    const to = dateKeyOf(next.to);
    const earliest = addDays(to, -(MAX_ANALYTICS_DAYS - 1));
    const from = dateKeyOf(next.from) < earliest ? earliest : dateKeyOf(next.from);
    setRange({ from, to: to > today ? today : to });
  }

  async function download(format: 'csv' | 'pdf') {
    setExporting(format);
    setExportError(false);
    try {
      const blob = await api.merchantAnalytics.export(storeId, { ...filters, format });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = exportFileName(range, format);
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch {
      setExportError(true);
    } finally {
      setExporting(null);
    }
  }

  const change = (cur: number, prev: number) => (compare ? percentChange(cur, prev) : null);
  const vsPrev = t(`${k}.vsPrevious`);
  const minutes = (m: number | null) =>
    m === null ? t(`${k}.none`) : t(`${k}.minutes`, { count: Math.round(m) });
  const points = compareSeries(data.series, data.previousSeries);
  const rangeText = {
    from: formatDate(data.range.from, locale),
    to: formatDate(data.range.to, locale),
  };
  const dayTick = (key: string) => formatDay(key, locale);

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t(`${k}.intro`)}</p>

      <TodayCards today={data.today} />

      <div className="flex flex-col gap-3 rounded-lg border p-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1">
            <Label>{t(`${k}.range`)}</Label>
            <DateRangePicker
              value={picked}
              onChange={pickRange}
              placeholder={t(`${k}.rangePlaceholder`)}
              formatDate={(d) => formatDate(dateKeyOf(d), locale)}
              presets={ANALYTICS_PRESETS.map((p) => ({
                label: t(`${k}.presets.${p}`),
                range: () => {
                  const r = presetRange(p, today);
                  return { from: dateOfKey(r.from), to: dateOfKey(r.to) };
                },
              }))}
            />
          </div>
          <div className="flex w-36 flex-col gap-1">
            <Label htmlFor="analytics-granularity">{t(`${k}.granularity`)}</Label>
            <Select
              id="analytics-granularity"
              value={granularity}
              onValueChange={(v) => setGranularity(v as AnalyticsGranularity)}
              options={(['day', 'week', 'month'] as const).map((g) => ({
                value: g,
                label: t(`${k}.granularities.${g}`),
              }))}
            />
          </div>
          <div className="flex h-10 items-center gap-2">
            <Switch id="analytics-compare" checked={compare} onCheckedChange={setCompare} />
            <Label htmlFor="analytics-compare">{t(`${k}.compare`)}</Label>
          </div>
        </div>
        <div className="flex gap-2">
          {(['csv', 'pdf'] as const).map((f) => (
            <Button
              key={f}
              variant="outline"
              disabled={exporting !== null}
              onClick={() => void download(f)}
            >
              <Download aria-hidden />
              {t(f === 'csv' ? `${k}.exportCsv` : `${k}.exportPdf`)}
            </Button>
          ))}
        </div>
      </div>
      {exportError ? <FormError>{t(`${k}.exportFailed`)}</FormError> : null}
      {query.isError && !query.isPlaceholderData ? (
        <FormError>
          {t(`${k}.loadFailed`)}{' '}
          <button type="button" className="underline" onClick={() => void query.refetch()}>
            {t(`${k}.retry`)}
          </button>
        </FormError>
      ) : null}
      {compare ? (
        <p className="text-xs text-muted-foreground">
          {t(`${k}.comparedWith`, {
            from: formatDate(data.range.previousFrom, locale),
            to: formatDate(data.range.previousTo, locale),
          })}
        </p>
      ) : null}

      <div
        aria-busy={busy}
        className={`flex flex-col gap-4 transition-opacity ${busy ? 'opacity-60' : ''}`}
      >
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label={t(`${k}.kpi.revenue`)}
            value={formatCentavos(data.totals.revenueCentavos)}
            change={change(data.totals.revenueCentavos, data.previousTotals.revenueCentavos)}
            changeLabel={vsPrev}
          />
          <StatCard
            label={t(`${k}.kpi.orders`)}
            value={data.totals.orders}
            change={change(data.totals.orders, data.previousTotals.orders)}
            changeLabel={vsPrev}
          />
          <StatCard
            label={t(`${k}.kpi.averageOrder`)}
            value={formatCentavos(data.totals.averageOrderCentavos)}
            change={change(
              data.totals.averageOrderCentavos,
              data.previousTotals.averageOrderCentavos,
            )}
            changeLabel={vsPrev}
          />
          <StatCard
            label={t(`${k}.kpi.cancellationRate`)}
            value={formatBps(data.totals.cancellationRateBps)}
            change={
              compare
                ? pointsChange(
                    data.totals.cancellationRateBps,
                    data.previousTotals.cancellationRateBps,
                  )
                : null
            }
            changeLabel={vsPrev}
            invert
          />
          <StatCard
            label={t(`${k}.kpi.newCustomers`)}
            value={data.customers.new}
            change={change(data.customers.new, data.previousCustomers.new)}
            changeLabel={vsPrev}
          />
          <StatCard
            label={t(`${k}.kpi.returningCustomers`)}
            value={data.customers.returning}
            change={change(data.customers.returning, data.previousCustomers.returning)}
            changeLabel={vsPrev}
          />
          <StatCard
            label={t(`${k}.kpi.prep`)}
            value={minutes(data.prepTime.averageMinutes)}
            change={
              data.prepTime.averageMinutes !== null && data.prepTime.previousAverageMinutes !== null
                ? change(data.prepTime.averageMinutes, data.prepTime.previousAverageMinutes)
                : null
            }
            changeLabel={vsPrev}
            invert
          />
          {showWholesale ? (
            <StatCard
              label={t(`${k}.kpi.wholesale`)}
              value={formatCentavos(data.wholesale.revenueCentavos)}
              change={change(
                data.wholesale.revenueCentavos,
                data.wholesale.previousRevenueCentavos,
              )}
              changeLabel={vsPrev}
            />
          ) : null}
        </div>

        <Section title={t(`${k}.revenueChart.title`)}>
          <LineChart
            data={points}
            xKey="bucket"
            xFormatter={dayTick}
            valueFormatter={(v) => formatCentavos(v)}
            ariaLabel={t(`${k}.revenueChart.aria`, rangeText)}
            series={[
              { key: 'revenue', label: t(`${k}.revenueChart.current`) },
              ...(compare
                ? [{ key: 'previousRevenue' as const, label: t(`${k}.revenueChart.previous`) }]
                : []),
            ]}
          />
        </Section>

        <div className="grid gap-4 xl:grid-cols-2">
          <Section title={t(`${k}.peak.title`)} hint={t(`${k}.peak.hint`)}>
            {data.peakHours.length ? (
              <Heatmap
                values={peakGrid(data.peakHours)}
                rowLabels={WEEKDAYS.map((d) => formatWeekday(d, locale))}
                colLabels={HOURS}
                caption={t(`${k}.peak.caption`)}
                formatValue={(v) => t(`${k}.peak.orders`, { count: v })}
              />
            ) : (
              <p className="text-sm text-muted-foreground">{t(`${k}.peak.empty`)}</p>
            )}
          </Section>
          <Section title={t(`${k}.prepChart.title`)} hint={t(`${k}.prepChart.hint`)}>
            <LineChart
              data={points}
              xKey="bucket"
              xFormatter={dayTick}
              valueFormatter={(v) => t(`${k}.minutes`, { count: Math.round(v) })}
              ariaLabel={t(`${k}.prepChart.aria`, rangeText)}
              height={220}
              series={[{ key: 'prep', label: t(`${k}.prepChart.series`) }]}
            />
          </Section>
        </div>

        <div className="grid gap-4 xl:grid-cols-2">
          <TopProducts title={t(`${k}.top.byQuantity`)} rows={data.topProducts.byQuantity} />
          <TopProducts title={t(`${k}.top.byRevenue`)} rows={data.topProducts.byRevenue} />
        </div>

        <div className="grid gap-4 xl:grid-cols-2">
          <Section title={t(`${k}.customers.title`)} hint={t(`${k}.customers.hint`)}>
            <BarChart
              data={[
                { label: t(`${k}.revenueChart.current`), ...data.customers },
                ...(compare
                  ? [{ label: t(`${k}.revenueChart.previous`), ...data.previousCustomers }]
                  : []),
              ]}
              xKey="label"
              stacked
              height={220}
              ariaLabel={t(`${k}.customers.aria`)}
              series={[
                { key: 'new', label: t(`${k}.customers.new`) },
                { key: 'returning', label: t(`${k}.customers.returning`) },
              ]}
            />
          </Section>
          <WeeklySummaryCard />
        </div>

        <PromoTable rows={data.promos} />

        {showWholesale ? (
          <Section title={t(`${k}.wholesale.title`)} hint={t(`${k}.wholesale.hint`)}>
            <p className="text-2xl font-bold tabular-nums">
              {formatCentavos(data.wholesale.revenueCentavos)}
            </p>
            <p className="text-sm text-muted-foreground">
              {t(`${k}.wholesale.orders`, { count: data.wholesale.deliveredOrders })}
            </p>
          </Section>
        ) : null}
      </div>

      <PriceComparisonTable
        data={prices.data}
        loading={prices.isPending}
        failed={prices.isError}
        hasProducts={productIds.length > 0}
      />
    </div>
  );
}

function TodayCards({ today }: { today: MerchantAnalytics['today'] }) {
  const { t } = useTranslation('merchant');
  const k = 'analytics';
  const cards: {
    label: 'revenue' | 'orders' | 'averageOrder' | 'cancellationRate';
    pick: (x: AnalyticsKpi) => number;
    show: (n: number) => string;
    rate?: boolean;
  }[] = [
    { label: 'revenue', pick: (x) => x.revenueCentavos, show: (n) => formatCentavos(n) },
    { label: 'orders', pick: (x) => x.orders, show: String },
    {
      label: 'averageOrder',
      pick: (x) => x.averageOrderCentavos,
      show: (n) => formatCentavos(n),
    },
    { label: 'cancellationRate', pick: (x) => x.cancellationRateBps, show: formatBps, rate: true },
  ];
  return (
    <section aria-labelledby="analytics-today" className="flex flex-col gap-2">
      <h2 id="analytics-today" className="font-semibold">
        {t(`${k}.today.title`)}
      </h2>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((c) => {
          const now = c.pick(today.today);
          const diff = c.rate ? pointsChange : percentChange;
          return (
            <StatCard
              key={c.label}
              label={t(`${k}.kpi.${c.label}`)}
              value={c.show(now)}
              change={diff(now, c.pick(today.yesterday))}
              changeLabel={t(`${k}.today.vsYesterday`)}
              moreChanges={[
                {
                  change: diff(now, c.pick(today.sameDayLastWeek)),
                  label: t(`${k}.today.vsLastWeek`),
                },
              ]}
              invert={c.rate}
            />
          );
        })}
      </div>
    </section>
  );
}
