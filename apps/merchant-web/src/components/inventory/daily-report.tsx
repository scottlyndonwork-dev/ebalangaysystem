'use client';
import { queryKeys, type StockReportFilters, useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  addManilaDays,
  type InventoryReport,
  type InventoryReportItem,
  manilaDateKey,
  manilaWallTimeToUtc,
} from '@ebalangay/shared';
import {
  Button,
  type ColumnDef,
  DataTable,
  Input,
  Label,
  useCursorPagination,
} from '@ebalangay/ui-web';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import { FormError } from '@/components/code-form';
import { signed, STOCK_ROWS_PER_PAGE, unitKey } from '@/lib/inventory';
import { useErrorText } from '@/lib/use-error-text';
import { UnitCell } from './unit-cell';
import { useTableLabels } from './use-table-labels';

const MOVES = [
  'sold',
  'walkIn',
  'wasted',
  'restocked',
  'returned',
  'cancelled',
  'adjusted',
] as const;
const shown = (key: (typeof MOVES)[number], n: number) => (key === 'adjusted' ? signed(n) : n);

const dayFrom = (date: string, days: number) =>
  manilaDateKey(addManilaDays(manilaWallTimeToUtc(date), days));

/** What moved on one day, starting with today. */
export function DailyReport({
  storeId,
  firstDay,
  initial,
}: {
  storeId: string;
  /** The day the store was made; nothing moved before it. */
  firstDay: string;
  /** Today's first page. */
  initial: InventoryReport;
}) {
  const { t } = useTranslation('merchant');
  const today = initial.date;
  const [date, setDate] = useState(today);
  // While a date is being typed it can be empty or far away; the report waits for a real one.
  const [draft, setDraft] = useState(today);
  const open = (day: string) => {
    setDraft(day);
    setDate(day);
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-end gap-2">
        <Button
          variant="outline"
          aria-label={t('inventory.report.previousDay')}
          disabled={date <= firstDay}
          onClick={() => open(dayFrom(date, -1))}
        >
          <ChevronLeft />
        </Button>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="report-day">{t('inventory.report.day')}</Label>
          <Input
            id="report-day"
            type="date"
            min={firstDay}
            max={today}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              if (e.target.value && e.target.validity.valid) setDate(e.target.value);
            }}
            onBlur={() => setDraft(date)}
          />
        </div>
        <Button
          variant="outline"
          aria-label={t('inventory.report.nextDay')}
          disabled={date >= today}
          onClick={() => open(dayFrom(date, 1))}
        >
          <ChevronRight />
        </Button>
      </div>
      <DayTable
        key={date}
        storeId={storeId}
        date={date}
        isToday={date === today}
        initial={date === today ? initial : null}
      />
    </div>
  );
}

function DayTable({
  storeId,
  date,
  isToday,
  initial,
}: {
  storeId: string;
  date: string;
  isToday: boolean;
  initial: InventoryReport | null;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const errorText = useErrorText();
  const pages = useCursorPagination();
  const query: StockReportFilters = {
    date,
    limit: STOCK_ROWS_PER_PAGE,
    ...(pages.cursor ? { cursor: pages.cursor } : {}),
  };
  const report = useQuery({
    queryKey: queryKeys.products.stockReport(storeId, query),
    queryFn: ({ signal }) => api.inventory.report(storeId, query, signal),
    placeholderData: keepPreviousData,
    ...(initial && !pages.cursor ? { initialData: initial } : {}),
  });
  const totals = report.data?.totals;

  const columns = useMemo<ColumnDef<InventoryReportItem, unknown>[]>(() => {
    const number = (
      id: string,
      header: string,
      value: (i: InventoryReportItem) => string | number,
    ): ColumnDef<InventoryReportItem, unknown> => ({
      id,
      header,
      cell: ({ row }) => <span className="tabular-nums">{value(row.original)}</span>,
    });
    return [
      {
        id: 'item',
        header: t('inventory.item'),
        cell: ({ row: { original: i } }) => <UnitCell unit={i} details={[i.sku]} />,
        enableHiding: false,
      },
      number('opening', t('inventory.report.opening'), (i) => i.opening ?? '–'),
      number(
        'closing',
        t(isToday ? 'inventory.report.closingNow' : 'inventory.report.closing'),
        (i) => i.closing ?? '–',
      ),
      ...MOVES.map((key) => number(key, t(`inventory.report.${key}`), (i) => shown(key, i[key]))),
    ];
  }, [t, isToday]);
  const labels = useTableLabels(t('inventory.report.empty'));

  return (
    <>
      <FormError>{report.error ? errorText(report.error) : null}</FormError>
      {totals ? (
        <section aria-label={t('inventory.report.totals')}>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {MOVES.map((key) => (
              <div key={key} className="rounded-lg border bg-background p-3">
                <dt className="text-xs text-muted-foreground">{t(`inventory.report.${key}`)}</dt>
                <dd className="text-lg font-semibold tabular-nums">{shown(key, totals[key])}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
      <DataTable
        caption={t('inventory.tabs.report')}
        columns={columns}
        data={report.data?.items ?? []}
        getRowId={unitKey}
        loading={report.isPending}
        hasNextPage={Boolean(report.data?.nextCursor)}
        hasPreviousPage={pages.hasPreviousPage}
        onNextPage={() => pages.next(report.data?.nextCursor ?? null)}
        onPreviousPage={pages.previous}
        labels={labels}
      />
    </>
  );
}
