import { getServerT } from '@ebalangay/i18n/server';
import { formatCentavos, formatManila, manilaWallTimeToUtc } from '@ebalangay/shared';
import PDFDocument from 'pdfkit';
import type { Tx } from '../../db.js';
import { AppError } from '../../lib/errors.js';
import type { Storage } from '../../lib/storage.js';
import { dateColumnKey } from './service.js';

export interface StatementLine {
  label: string;
  date: Date;
  salesCentavos: number;
  commissionCentavos: number;
  /** Discounts, refunds, fees and everything else. */
  adjustmentsCentavos: number;
}

export interface StatementData {
  id: string;
  store: { name: string; address: string };
  /** Manila calendar days. */
  periodStart: string;
  periodEnd: string;
  orderCount: number;
  grossCentavos: number;
  commissionCentavos: number;
  feesCentavos: number;
  adjustmentsCentavos: number;
  netPayableCentavos: number;
  lines: StatementLine[];
}

/** The built-in PDF fonts only have Latin-1 letters: no peso sign, no emoji. */
const latin = (s: string) => s.normalize('NFC').replace(/[^\x20-\x7e\xa0-\xff]/gu, '?');
const money = (centavos: number) => formatCentavos(centavos, { symbol: false });
const day = (d: Date) => formatManila(d, 'en-PH', { dateStyle: 'medium' });

const COLUMNS = [
  { x: 50, width: 95, align: 'left' },
  { x: 145, width: 80, align: 'left' },
  { x: 225, width: 80, align: 'right' },
  { x: 305, width: 80, align: 'right' },
  { x: 385, width: 80, align: 'right' },
  { x: 465, width: 80, align: 'right' },
] as const;
const ROW = 16;
const BOTTOM = 770;

/** A4, in English. It shows no payout details, which can still change, so one copy is enough. */
export function renderStatement(s: StatementData): Promise<Buffer> {
  const t = getServerT('en');
  const doc = new PDFDocument({ size: 'A4', margin: 50, bufferPages: true });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  doc.font('Helvetica-Bold').fontSize(18).text(t('common:statement.title'));
  doc.moveDown(0.5).fontSize(12).text(latin(s.store.name));
  doc.font('Helvetica').fontSize(9).text(latin(s.store.address));
  doc.moveDown(0.5);
  doc.text(t('common:statement.number', { id: s.id }));
  doc.text(
    t('common:statement.period', {
      from: day(manilaWallTimeToUtc(s.periodStart)),
      to: day(manilaWallTimeToUtc(s.periodEnd)),
    }),
  );
  doc.text(t('common:statement.currency'));

  let y = doc.y + 14;
  const total = (label: string, value: string, bold = false) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10);
    doc.text(label, 50, y, { width: 350, lineBreak: false });
    doc.text(value, 400, y, { width: 145, align: 'right' });
    y += ROW;
  };
  total(t('common:statement.orders'), String(s.orderCount));
  total(t('common:statement.gross'), money(s.grossCentavos));
  total(t('common:statement.commission'), money(0 - s.commissionCentavos));
  if (s.feesCentavos) total(t('common:statement.fees'), money(0 - s.feesCentavos));
  total(t('common:statement.adjustments'), money(s.adjustmentsCentavos));
  total(t('common:statement.net'), money(s.netPayableCentavos), true);

  const row = (cells: readonly string[], bold = false) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
    COLUMNS.forEach((c, i) => {
      doc.text(cells[i] ?? '', c.x, y, { width: c.width, align: c.align });
    });
    y += ROW;
  };
  const header = () => {
    row(
      [
        t('common:statement.order'),
        t('common:statement.date'),
        t('common:statement.salesColumn'),
        t('common:statement.commission'),
        t('common:statement.adjustmentsColumn'),
        t('common:statement.netColumn'),
      ],
      true,
    );
    doc
      .moveTo(50, y - 4)
      .lineTo(545, y - 4)
      .lineWidth(0.5)
      .stroke();
  };
  y += 14;
  header();
  for (const l of s.lines) {
    if (y + ROW > BOTTOM) {
      doc.addPage();
      y = 50;
      header();
    }
    row([
      latin(l.label),
      day(l.date),
      money(l.salesCentavos),
      money(l.commissionCentavos),
      money(l.adjustmentsCentavos),
      money(l.salesCentavos + l.commissionCentavos + l.adjustmentsCentavos),
    ]);
  }

  const { count } = doc.bufferedPageRange();
  for (let i = 0; i < count; i++) {
    doc.switchToPage(i);
    // Writing inside the bottom margin would otherwise start a new page.
    doc.page.margins.bottom = 0;
    doc
      .font('Helvetica')
      .fontSize(8)
      .text(t('common:statement.page', { page: i + 1, pages: count }), 50, 800, {
        width: 495,
        align: 'center',
      });
  }
  doc.end();
  return done;
}

/** One line per order; entries without an order share an "Other" line. */
async function loadStatement(tx: Tx, settlementId: string): Promise<StatementData> {
  const s = await tx.settlement.findUnique({
    where: { id: settlementId },
    include: {
      merchant: {
        select: { name: true, addressLine: true, barangay: true, city: true, province: true },
      },
      items: {
        orderBy: { id: 'asc' },
        include: {
          order: { select: { code: true } },
          walletTransaction: { select: { createdAt: true } },
        },
      },
    },
  });
  if (!s?.merchant) throw new AppError('NOT_FOUND', 'Settlement not found');
  const lines = new Map<string, StatementLine>();
  for (const i of s.items) {
    const key = i.orderId ?? '';
    const line = lines.get(key) ?? {
      label: i.order?.code ?? getServerT('en')('common:statement.other'),
      date: i.walletTransaction?.createdAt ?? s.createdAt,
      salesCentavos: 0,
      commissionCentavos: 0,
      adjustmentsCentavos: 0,
    };
    const amount = Number(i.amountCentavos);
    if (i.type === 'order') line.salesCentavos += amount;
    else if (i.type === 'commission') line.commissionCentavos += amount;
    else line.adjustmentsCentavos += amount;
    lines.set(key, line);
  }
  const { name, addressLine, barangay, city, province } = s.merchant;
  return {
    id: s.id,
    store: { name, address: [addressLine, barangay, city, province].join(', ') },
    periodStart: dateColumnKey(s.periodStart),
    periodEnd: dateColumnKey(s.periodEnd),
    orderCount: s.orderCount,
    grossCentavos: Number(s.grossCentavos),
    commissionCentavos: Number(s.commissionCentavos),
    feesCentavos: Number(s.feesCentavos),
    adjustmentsCentavos: Number(s.adjustmentsCentavos),
    netPayableCentavos: Number(s.netPayableCentavos),
    lines: [...lines.values()],
  };
}

/**
 * Signed link to the statement PDF, made the first time someone asks. `run` supplies the
 * transaction (the store's RLS context, or a plain one for admins); rendering and uploading happen
 * outside it. The key is fixed, so two first requests just write the same file.
 */
export async function statementLink(
  storage: Storage,
  run: <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>,
  settlementId: string,
): Promise<{ url: string; expiresAt: string }> {
  const s = await run((tx) =>
    tx.settlement.findUnique({
      where: { id: settlementId },
      select: { merchantId: true, statementFileKey: true },
    }),
  );
  if (!s?.merchantId) throw new AppError('NOT_FOUND', 'Settlement not found');
  const key = s.statementFileKey ?? `merchants/${s.merchantId}/statements/${settlementId}.pdf`;
  if (!s.statementFileKey) {
    const pdf = await renderStatement(await run((tx) => loadStatement(tx, settlementId)));
    await storage.put('private', key, pdf, 'application/pdf');
    await run((tx) =>
      tx.settlement.update({ where: { id: settlementId }, data: { statementFileKey: key } }),
    );
  }
  const { url, expiresAt } = await storage.presignDownload(key);
  return { url, expiresAt: expiresAt.toISOString() };
}
