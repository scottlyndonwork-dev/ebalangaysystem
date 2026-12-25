import { getServerT } from '@ebalangay/i18n/server';
import { type AnalyticsKpi, type MerchantAnalytics, manilaWallTimeToUtc } from '@ebalangay/shared';
import { csvFile, csvLine, type CsvValue, pesos } from '../../lib/csv.js';
import { latin, newPdf, PDF_BOTTOM, pdfDay as day, pdfMoney as money } from '../../lib/pdf.js';

type Translate = (key: string, params?: Record<string, string | number>) => string;
/** Keys are built from a section prefix, so they can't be the typed literal keys. */
const t = getServerT('en') as unknown as Translate;
const L = (key: string, params?: Record<string, string | number>) =>
  t(`common:analyticsReport.${key}`, params);

const percent = (bps: number) => `${(bps / 100).toFixed(2)}%`;
const minutes = (m: number | null) => (m === null ? null : m.toFixed(1));
const cash = (c: number) => pesos(BigInt(c));

/** Metric, this period, previous period: shared by both formats. */
function summary(a: MerchantAnalytics, fmt: (c: number) => string | null) {
  const kpi = (label: string, pick: (k: AnalyticsKpi) => string | number | null) =>
    [L(label), pick(a.totals), pick(a.previousTotals)] as const;
  return [
    kpi('revenue', (k) => fmt(k.revenueCentavos)),
    kpi('orders', (k) => k.orders),
    kpi('delivered', (k) => k.deliveredOrders),
    kpi('cancelled', (k) => k.cancelledOrders),
    kpi('averageOrder', (k) => fmt(k.averageOrderCentavos)),
    kpi('cancellationRate', (k) => percent(k.cancellationRateBps)),
    [
      L('wholesaleRevenue'),
      fmt(a.wholesale.revenueCentavos),
      fmt(a.wholesale.previousRevenueCentavos),
    ],
    [L('newCustomers'), a.customers.new, a.previousCustomers.new],
    [L('returningCustomers'), a.customers.returning, a.previousCustomers.returning],
    [
      L('averagePrep'),
      minutes(a.prepTime.averageMinutes),
      minutes(a.prepTime.previousAverageMinutes),
    ],
  ] as const;
}

/** Sections separated by a blank line; amounts in pesos without a sign so sheets read them as numbers. */
export function analyticsCsv(a: MerchantAnalytics): string {
  const lines: string[] = [];
  const add = (...cells: CsvValue[]) => lines.push(csvLine(cells));
  add(L('title'));
  add(L('period', { from: a.range.from, to: a.range.to }));
  add(L('compared', { from: a.range.previousFrom, to: a.range.previousTo }));
  add();
  add(L('metric'), L('current'), L('previous'));
  for (const row of summary(a, cash)) add(...row);
  add();
  add(L('bucket'), L('orders'), L('delivered'), L('revenue'), L('averagePrep'));
  for (const p of a.series) {
    add(
      p.bucket,
      p.orders,
      p.deliveredOrders,
      cash(p.revenueCentavos),
      minutes(p.averagePrepMinutes),
    );
  }
  add();
  add(L('topByRevenue'), L('quantity'), L('revenue'));
  for (const p of a.topProducts.byRevenue) add(p.name, p.quantity, cash(p.revenueCentavos));
  add();
  add(L('promo'), L('kind'), L('orders'), L('discountGiven'), L('revenue'));
  for (const p of a.promos) {
    add(p.name, L(`kinds.${p.kind}`), p.orders, cash(p.discountCentavos), cash(p.revenueCentavos));
  }
  return csvFile(lines);
}

const ROW = 16;

/** A4, in English, like the settlement statement. */
export function analyticsPdf(a: MerchantAnalytics, store: { name: string }): Promise<Buffer> {
  const { doc, finish } = newPdf();
  const from = (k: string) => day(manilaWallTimeToUtc(k));

  doc.font('Helvetica-Bold').fontSize(18).text(L('title'));
  doc.moveDown(0.5).fontSize(12).text(latin(store.name));
  doc.font('Helvetica').fontSize(9);
  doc.text(L('period', { from: from(a.range.from), to: from(a.range.to) }));
  doc.text(L('compared', { from: from(a.range.previousFrom), to: from(a.range.previousTo) }));
  doc.text(L('currency'));

  let y = doc.y + 14;
  const table = (cols: readonly { x: number; width: number; align: 'left' | 'right' }[]) => {
    const row = (cells: readonly (string | number | null)[], bold = false) => {
      if (y + ROW > PDF_BOTTOM) {
        doc.addPage();
        y = 50;
      }
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
      cols.forEach((c, i) => {
        const v = cells[i];
        doc.text(v === null || v === undefined ? '-' : latin(String(v)), c.x, y, {
          width: c.width,
          align: c.align,
          lineBreak: false,
        });
      });
      y += ROW;
    };
    return row;
  };
  const gap = () => {
    y += 10;
  };

  const three = table([
    { x: 50, width: 245, align: 'left' },
    { x: 295, width: 125, align: 'right' },
    { x: 420, width: 125, align: 'right' },
  ]);
  three([L('metric'), L('current'), L('previous')], true);
  for (const row of summary(a, money)) three(row);
  gap();

  const five = table([
    { x: 50, width: 175, align: 'left' },
    { x: 225, width: 80, align: 'right' },
    { x: 305, width: 80, align: 'right' },
    { x: 385, width: 80, align: 'right' },
    { x: 465, width: 80, align: 'right' },
  ]);
  five([L('bucket'), L('orders'), L('delivered'), L('revenue'), L('averagePrep')], true);
  for (const p of a.series) {
    five([
      from(p.bucket),
      p.orders,
      p.deliveredOrders,
      money(p.revenueCentavos),
      minutes(p.averagePrepMinutes),
    ]);
  }
  gap();

  three([L('topByRevenue'), L('quantity'), L('revenue')], true);
  for (const p of a.topProducts.byRevenue) three([p.name, p.quantity, money(p.revenueCentavos)]);

  if (a.promos.length) {
    gap();
    five([L('promo'), L('kind'), L('orders'), L('discountGiven'), L('revenue')], true);
    for (const p of a.promos) {
      five([
        p.name,
        L(`kinds.${p.kind}`),
        p.orders,
        money(p.discountCentavos),
        money(p.revenueCentavos),
      ]);
    }
  }

  return finish((page, pages) => L('page', { page, pages }));
}

/** e.g. analytics-2026-12-01-to-2026-12-25.csv */
export const exportFilename = (a: MerchantAnalytics, ext: 'csv' | 'pdf') =>
  `analytics-${a.range.from}-to-${a.range.to}.${ext}`;
