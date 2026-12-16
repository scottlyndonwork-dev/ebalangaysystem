import { inflateSync } from 'node:zlib';

/** Text drawn in a PDF: its compressed streams, with the hex strings decoded. */
export function pdfText(pdf: Buffer): string {
  let text = '';
  for (let at = pdf.indexOf('stream\n'); at >= 0; at = pdf.indexOf('stream\n', at + 1)) {
    const end = pdf.indexOf('endstream', at);
    try {
      const page = inflateSync(pdf.subarray(at + 7, end)).toString('latin1');
      for (const line of page.split('\n')) {
        const hex = [...line.matchAll(/<([0-9a-f]+)>/g)].map((m) => m[1]).join('');
        if (hex) text += `${Buffer.from(hex, 'hex').toString('latin1')}\n`;
      }
    } catch {
      // "endstream\n" also matches, and fonts aren't text.
    }
  }
  return text;
}
