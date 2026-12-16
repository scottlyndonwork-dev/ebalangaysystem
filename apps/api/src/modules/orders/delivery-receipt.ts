import { getServerT } from '@ebalangay/i18n/server';
import type { MerchantOrder, OrderStatus } from '@ebalangay/shared';
import { AppError } from '../../lib/errors.js';
import { latin, newPdf, PDF_BOTTOM, pdfDay, pdfMoney } from '../../lib/pdf.js';

export interface ReceiptStore {
  name: string;
  address: string;
  phone: string;
}

/** Nothing to deliver yet, or nothing any more. */
const NO_RECEIPT: readonly OrderStatus[] = ['pending_payment', 'placed', 'cancelled'];

export function assertReceiptAllowed(o: MerchantOrder): void {
  if (o.type !== 'wholesale') {
    throw new AppError('CONFLICT', 'Delivery receipts are for wholesale orders');
  }
  if (NO_RECEIPT.includes(o.status)) {
    throw new AppError('CONFLICT', 'This order has nothing to deliver', { status: o.status });
  }
}

const COLUMNS = [
  { x: 50, width: 45, align: 'right' },
  { x: 110, width: 245, align: 'left' },
  { x: 365, width: 85, align: 'right' },
  { x: 460, width: 85, align: 'right' },
] as const;

/**
 * A4, in English, made fresh on every request: items can still change through replacements.
 * It goes with the goods and the buyer signs it. It is not a BIR invoice, and says so.
 */
export function renderDeliveryReceipt(o: MerchantOrder, store: ReceiptStore): Promise<Buffer> {
  const t = getServerT('en');
  const { doc, finish } = newPdf();
  let y = 0;
  /** Starts a new page when `height` no longer fits; true if it did. */
  const breakFor = (height: number) => {
    if (y + height <= PDF_BOTTOM) return false;
    doc.addPage();
    y = 50;
    return true;
  };

  doc.font('Helvetica-Bold').fontSize(18).text(t('common:deliveryReceipt.title'));
  doc.moveDown(0.5).fontSize(12).text(latin(store.name));
  doc.font('Helvetica').fontSize(9).text(latin(store.address)).text(latin(store.phone));
  doc.moveDown(0.5);
  doc.text(t('common:deliveryReceipt.order', { code: o.code }));
  doc.text(t('common:deliveryReceipt.date', { date: pdfDay(new Date(o.placedAt ?? o.createdAt)) }));
  if (o.scheduledFor) {
    doc.text(t('common:deliveryReceipt.deliverOn', { date: pdfDay(new Date(o.scheduledFor)) }));
  }

  const a = o.deliveryAddress;
  doc.moveDown(0.8).font('Helvetica-Bold').text(t('common:deliveryReceipt.deliverTo'));
  doc.font('Helvetica').text(latin(a?.recipientName ?? o.customerName ?? ''));
  if (a) {
    const lines = [a.line1, a.line2, a.barangay, a.city, a.province, a.postalCode];
    doc.text(latin(lines.filter(Boolean).join(', '))).text(a.phone);
  }

  y = doc.y + 18;
  const print = (cells: readonly string[], height: number) => {
    COLUMNS.forEach((c, i) => {
      doc.text(cells[i] ?? '', c.x, y, { width: c.width, align: c.align });
    });
    y += height + 6;
  };
  const rule = () => {
    doc
      .moveTo(50, y - 4)
      .lineTo(545, y - 4)
      .lineWidth(0.5)
      .stroke();
  };
  const header = () => {
    doc.font('Helvetica-Bold').fontSize(9);
    print(
      [
        t('common:deliveryReceipt.quantity'),
        t('common:deliveryReceipt.item'),
        t('common:deliveryReceipt.unitPrice'),
        t('common:deliveryReceipt.amount'),
      ],
      10,
    );
    rule();
    doc.font('Helvetica').fontSize(9);
  };
  header();
  for (const i of o.items) {
    if (i.removedAt !== null) continue;
    const options = [i.variantName, ...i.modifiers.map((m) => m.name)].filter(Boolean);
    const cells = [
      String(i.quantity),
      latin(options.length ? `${i.name} (${options.join(', ')})` : i.name),
      pdfMoney(i.unitPriceCentavos),
      pdfMoney(i.lineTotalCentavos),
    ];
    // Long names wrap, so rows differ in height.
    const height = Math.max(
      ...COLUMNS.map((c, n) => doc.heightOfString(cells[n] ?? '', { width: c.width })),
    );
    if (breakFor(height)) header();
    print(cells, height);
  }

  const p = o.pricing;
  // Service fee, tip, points and the rest, so the lines always add up to the total.
  const other = p.totalCentavos - p.subtotalCentavos - p.deliveryFeeCentavos + p.discountCentavos;
  const total = (label: string, centavos: number, bold = false) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10);
    doc.text(label, 250, y, { width: 200, align: 'right', lineBreak: false });
    doc.text(pdfMoney(centavos), 460, y, { width: 85, align: 'right' });
    y += 16;
  };
  breakFor(110);
  rule();
  y += 4;
  total(t('common:deliveryReceipt.subtotal'), p.subtotalCentavos);
  if (p.discountCentavos) total(t('common:deliveryReceipt.discount'), 0 - p.discountCentavos);
  total(t('common:deliveryReceipt.delivery'), p.deliveryFeeCentavos);
  if (other) total(t('common:deliveryReceipt.other'), other);
  total(t('common:deliveryReceipt.total'), p.totalCentavos, true);
  if (o.paymentMethod === 'cod' && o.paymentStatus !== 'paid') {
    total(t('common:deliveryReceipt.collect'), p.amountDueCentavos, true);
  }

  // Signatures stay together on one page.
  breakFor(130);
  y += 12;
  doc.font('Helvetica').fontSize(9);
  doc.text(t('common:deliveryReceipt.currency'), 50, y, { width: 495 });
  doc.text(t('common:deliveryReceipt.received'), 50, doc.y + 2, { width: 495 });
  y = doc.y + 38;
  const signatures = [
    { x: 50, label: t('common:deliveryReceipt.receivedBy') },
    { x: 330, label: t('common:deliveryReceipt.dateReceived') },
  ];
  for (const s of signatures) {
    doc
      .moveTo(s.x, y)
      .lineTo(s.x + 215, y)
      .stroke();
    doc.text(s.label, s.x, y + 4, { width: 215 });
  }
  doc.fontSize(8).text(t('common:deliveryReceipt.notInvoice'), 50, y + 28, { width: 495 });

  return finish((page, pages) => t('common:deliveryReceipt.page', { page, pages }));
}
