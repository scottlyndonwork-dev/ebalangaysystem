import { getServerT } from '@ebalangay/i18n/server';
import type { Tx } from '../../db.js';
import { AppError } from '../../lib/errors.js';
import { latin, newPdf, pdfDay as day, pdfMoney as money } from '../../lib/pdf.js';
import type { Storage } from '../../lib/storage.js';

export interface InvoiceData {
  number: string;
  store: { name: string; address: string };
  plan: string | null;
  amountCentavos: number;
  status: string;
  issuedAt: Date;
  dueAt: Date;
  paidAt: Date | null;
  periodStart: Date | null;
  /** Exclusive: the next period starts at this instant. */
  periodEnd: Date | null;
}

/** A4, in English. */
export function renderInvoice(i: InvoiceData): Promise<Buffer> {
  const t = getServerT('en');
  const { doc, finish } = newPdf();

  doc.font('Helvetica-Bold').fontSize(18).text(t('common:invoice.title'));
  doc.font('Helvetica').fontSize(9).text(t('common:invoice.issuer'));
  doc.moveDown(0.8).font('Helvetica-Bold').fontSize(10).text(t('common:invoice.billTo'));
  doc.font('Helvetica').fontSize(12).text(latin(i.store.name));
  doc.fontSize(9).text(latin(i.store.address));
  doc.moveDown(0.8).fontSize(10);
  doc.text(t('common:invoice.number', { number: i.number }));
  doc.text(t('common:invoice.issued', { date: day(i.issuedAt) }));
  doc.text(
    i.paidAt
      ? t('common:invoice.paid', { date: day(i.paidAt) })
      : i.status === 'void'
        ? t('common:invoice.void')
        : t('common:invoice.due', { date: day(i.dueAt) }),
  );
  doc.text(t('common:invoice.currency'));

  let y = doc.y + 18;
  const row = (label: string, value: string, bold = false) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10);
    doc.text(label, 50, y, { width: 350, lineBreak: false });
    doc.text(value, 400, y, { width: 145, align: 'right' });
    y += 18;
  };
  const period =
    i.periodStart && i.periodEnd
      ? t('common:invoice.period', {
          from: day(i.periodStart),
          to: day(new Date(i.periodEnd.getTime() - 1)),
        })
      : '';
  row(
    `${t('common:invoice.plan', { plan: latin(i.plan ?? '-') })} ${period}`,
    money(i.amountCentavos),
  );
  doc
    .moveTo(50, y - 4)
    .lineTo(545, y - 4)
    .lineWidth(0.5)
    .stroke();
  row(t('common:invoice.total'), money(i.amountCentavos), true);
  doc
    .font('Helvetica')
    .fontSize(8)
    .text(t('common:invoice.chargedFromBalance'), 50, y + 10, { width: 495 });
  doc.text(t('common:invoice.notOfficialReceipt'), { width: 495 });

  return finish((page, pages) => t('common:invoice.page', { page, pages }));
}

async function loadInvoice(tx: Tx, invoiceId: string): Promise<InvoiceData> {
  const i = await tx.invoice.findUnique({
    where: { id: invoiceId },
    include: {
      subscription: { select: { plan: true } },
      merchant: {
        select: { name: true, addressLine: true, barangay: true, city: true, province: true },
      },
    },
  });
  if (!i?.merchant) throw new AppError('NOT_FOUND', 'Invoice not found');
  const { name, addressLine, barangay, city, province } = i.merchant;
  return {
    number: i.number,
    store: { name, address: [addressLine, barangay, city, province].join(', ') },
    plan: i.subscription?.plan ?? null,
    amountCentavos: Number(i.amountCentavos),
    status: i.status,
    issuedAt: i.createdAt,
    dueAt: i.dueAt,
    paidAt: i.paidAt,
    periodStart: i.periodStart,
    periodEnd: i.periodEnd,
  };
}

/**
 * Signed link to the invoice PDF. The file name carries the status, so an invoice paid after its
 * PDF was made gets a new one; until then the stored file is reused.
 */
export async function invoiceLink(
  storage: Storage,
  run: <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>,
  merchantId: string,
  invoiceId: string,
): Promise<{ url: string; expiresAt: string }> {
  const inv = await run((tx) =>
    tx.invoice.findFirst({
      where: { id: invoiceId, merchantId },
      select: { status: true, pdfFileKey: true },
    }),
  );
  if (!inv) throw new AppError('NOT_FOUND', 'Invoice not found');
  const key = `merchants/${merchantId}/invoices/${invoiceId}-${inv.status}.pdf`;
  if (inv.pdfFileKey !== key) {
    const pdf = await renderInvoice(await run((tx) => loadInvoice(tx, invoiceId)));
    await storage.put('private', key, pdf, 'application/pdf');
    await run((tx) => tx.invoice.update({ where: { id: invoiceId }, data: { pdfFileKey: key } }));
  }
  const { url, expiresAt } = await storage.presignDownload(key);
  return { url, expiresAt: expiresAt.toISOString() };
}
