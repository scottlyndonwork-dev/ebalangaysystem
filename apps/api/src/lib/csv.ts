/** Spreadsheet apps run cells that start like a formula; a leading ' keeps them as text. */
export const UNSAFE_CELL = /^[=+\-@\t\r]/;

export type CsvValue = string | number | boolean | null;

export const csvCell = (v: CsvValue): string => {
  if (v === null) return '';
  const s = typeof v === 'string' && UNSAFE_CELL.test(v) ? `'${v}` : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const csvLine = (cells: readonly CsvValue[]): string => cells.map(csvCell).join(',');

/** 12345n -> "123.45"; negative amounts keep their sign. */
export function pesos(centavos: bigint | null): string | null {
  if (centavos === null) return null;
  const abs = centavos < 0n ? -centavos : centavos;
  return `${centavos < 0n ? '-' : ''}${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
}

/** The mark makes Excel read ₱ and ñ correctly. */
export const csvFile = (lines: readonly string[]): string => `\ufeff${lines.join('\r\n')}\r\n`;
