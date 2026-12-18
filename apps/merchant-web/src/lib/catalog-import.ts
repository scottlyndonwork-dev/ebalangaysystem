import {
  CATALOG_IMPORT_COLUMNS,
  type CatalogImportReport,
  type ImportRowError,
  manilaDateKey,
  MAX_IMPORT_BYTES,
} from '@ebalangay/shared';
import { toCsv } from '@ebalangay/ui-web';

export type ImportColumn = (typeof CATALOG_IMPORT_COLUMNS)[number];

/** Columns a new product can't do without; a row matched by SKU may leave them empty. */
export const REQUIRED_COLUMNS: readonly ImportColumn[] = ['name', 'price'];

/** Texts of the template's two sample rows, in the owner's language. */
export interface TemplateSamples {
  mealName: string;
  mealCategory: string;
  mealDescription: string;
  drinkName: string;
  drinkCategory: string;
}

/** The header row and two sample rows that show how each column is written. */
export function templateCsv(s: TemplateSamples): string {
  const rows: Record<ImportColumn, string>[] = [
    {
      name: s.mealName,
      price: '120.00',
      sku: 'MEAL-001',
      category: s.mealCategory,
      description: s.mealDescription,
      compare_at_price: '140.00',
      available: 'true',
      is_key: 'false',
      featured: 'true',
      dietary_tags: 'halal|no_pork',
      track_inventory: 'false',
      stock: '',
    },
    {
      name: s.drinkName,
      price: '35',
      sku: 'DRINK-001',
      category: s.drinkCategory,
      description: '',
      compare_at_price: '',
      available: 'true',
      is_key: 'false',
      featured: 'false',
      dietary_tags: 'vegan',
      track_inventory: 'true',
      stock: '24',
    },
  ];
  return toCsv(
    rows,
    CATALOG_IMPORT_COLUMNS.map((c) => ({ header: c, value: (row) => row[c] })),
  );
}

export const exportFileName = (now: Date = new Date()): string =>
  `catalog-${manilaDateKey(now)}.csv`;

export type FileProblem = 'empty' | 'tooBig' | 'notCsv';

/** Checked before sending, so the owner hears at once instead of after an upload. */
export function fileProblem(file: { name: string; size: number }): FileProblem | null {
  if (!/\.csv$/i.test(file.name)) return 'notCsv';
  if (file.size === 0) return 'empty';
  if (file.size > MAX_IMPORT_BYTES) return 'tooBig';
  return null;
}

/** What the owner can do after the check. */
export type NextStep = 'importAll' | 'importGood' | 'fixFile';

export function nextStep(report: CatalogImportReport): NextStep {
  const good = report.rowCount - report.invalidRows;
  if (good === 0) return 'fixFile';
  return report.errors.length === 0 ? 'importAll' : 'importGood';
}

/** Problems with the file as a whole (bad header, too many rows) rather than one product. */
export const isFileError = (report: CatalogImportReport): boolean =>
  report.rowCount === 0 && report.errors.length > 0;

/** Errors grouped by line, in file order, for one table row per bad line. */
export function errorsByLine(
  errors: readonly ImportRowError[],
): { line: number; errors: ImportRowError[] }[] {
  const byLine = new Map<number, ImportRowError[]>();
  for (const e of errors) byLine.set(e.line, [...(byLine.get(e.line) ?? []), e]);
  return [...byLine.entries()]
    .sort(([a], [b]) => a - b)
    .map(([line, list]) => ({ line, errors: list }));
}
