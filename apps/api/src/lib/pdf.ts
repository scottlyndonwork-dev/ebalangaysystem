import { formatCentavos, formatManila } from '@ebalangay/shared';
import PDFDocument from 'pdfkit';

/** Bottom of the writable area on an A4 page. */
export const PDF_BOTTOM = 770;

/** The built-in PDF fonts only have Latin-1 letters: no peso sign, no emoji. */
export const latin = (s: string) => s.normalize('NFC').replace(/[^\x20-\x7e\xa0-\xff]/gu, '?');
export const pdfMoney = (centavos: number) => formatCentavos(centavos, { symbol: false });
export const pdfDay = (d: Date) => formatManila(d, 'en-PH', { dateStyle: 'medium' });

/** A4 page. Call `finish` once, last: it numbers the pages and returns the file. */
export function newPdf() {
  const doc = new PDFDocument({ size: 'A4', margin: 50, bufferPages: true });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  const finish = (pageLabel: (page: number, pages: number) => string): Promise<Buffer> => {
    const { count } = doc.bufferedPageRange();
    for (let i = 0; i < count; i++) {
      doc.switchToPage(i);
      // Writing inside the bottom margin would otherwise start a new page.
      doc.page.margins.bottom = 0;
      doc
        .font('Helvetica')
        .fontSize(8)
        .text(pageLabel(i + 1, count), 50, 800, { width: 495, align: 'center' });
    }
    doc.end();
    return done;
  };
  return { doc, finish };
}
