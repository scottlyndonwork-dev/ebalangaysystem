import {
  CATALOG_IMPORT_COLUMNS,
  MAX_IMPORT_ROWS,
  type DietaryTag,
  type ImportErrorCode,
  type ImportRowError,
  dietaryTagSchema,
  pesosToCentavos,
} from '@ebalangay/shared';
import { parse } from 'csv-parse/sync';
import type { Tx } from '../../db.js';
import { catalogChanged, lockStock } from './events.js';
import { ensureLevels } from './products.js';
import { changeStock, syncKeyProductAutoPause } from './service.js';

type Column = (typeof CATALOG_IMPORT_COLUMNS)[number];
const KNOWN = new Set<string>(CATALOG_IMPORT_COLUMNS);

/** Parsed row; undefined = cell absent/empty (keep existing value on update, default on create). */
interface ImportRow {
  line: number;
  name?: string;
  priceCentavos?: number;
  sku?: string;
  category?: string;
  description?: string;
  compareAtPriceCentavos?: number;
  isAvailable?: boolean;
  isKey?: boolean;
  isFeatured?: boolean;
  dietaryTags?: DietaryTag[];
  trackInventory?: boolean;
  stock?: number;
  /** Existing product matched by SKU. */
  existingId?: string;
}

export interface ImportPlan {
  /** Rows without errors. */
  rows: ImportRow[];
  /** Paths as typed, parents before their subcategories. */
  newCategories: string[];
  errors: ImportRowError[];
  summary: {
    rowCount: number;
    invalidRows: number;
    created: number;
    updated: number;
    categoriesCreated: number;
  };
}

type Params = NonNullable<ImportRowError['params']>;

const BOOL: Record<string, boolean> = {
  true: true,
  false: false,
  yes: true,
  no: false,
  y: true,
  n: false,
  '1': true,
  '0': false,
};

/** "Meals > Rice meals" → ["Meals", "Rice meals"]. */
const categoryPath = (cell: string) => cell.split('>').map((part) => part.trim());
const pathKey = (path: readonly string[]) => path.join('>').toLowerCase();

/** Cells that a spreadsheet would run as a formula are exported with a leading quote. */
const UNSAFE_CELL = /^[=+\-@\t\r]/;
const unquote = (cell: string) =>
  cell.startsWith("'") && UNSAFE_CELL.test(cell.slice(1)) ? cell.slice(1) : cell;

const LIMITS: Partial<Record<Column, number>> = {
  name: 120,
  sku: 64,
  category: 163,
  description: 2000,
};

function parseRow(record: Record<string, string>, line: number, errors: ImportRowError[]) {
  const row: ImportRow = { line };
  const fail = (column: Column, code: ImportErrorCode, message: string, params?: Params) =>
    errors.push({ line, column, code, message, ...(params ? { params } : {}) });
  const cell = (c: Column) => {
    const v = unquote(record[c]?.trim() ?? '');
    if (!v) return undefined;
    const max = LIMITS[c];
    if (max && v.length > max) {
      fail(c, 'too_long', `Too long (max ${max} characters)`, { max });
      return undefined;
    }
    return v;
  };
  const money = (c: Column) => {
    const v = cell(c);
    if (v === undefined) return undefined;
    try {
      const n = pesosToCentavos(v.replace(/^₱/, ''));
      if (n < 0) throw new Error();
      return n;
    } catch {
      fail(c, 'not_money', 'Use a peso amount like 120 or 120.50');
      return undefined;
    }
  };
  const bool = (c: Column) => {
    const v = cell(c);
    if (v === undefined) return undefined;
    const b = BOOL[v.toLowerCase()];
    if (b === undefined) fail(c, 'not_boolean', 'Use true or false');
    return b;
  };

  row.name = cell('name');
  row.priceCentavos = money('price');
  row.sku = cell('sku');
  row.category = cell('category');
  if (row.category !== undefined) {
    const path = categoryPath(row.category);
    if (path.length > 2 || path.some((part) => !part || part.length > 80)) {
      fail(
        'category',
        'bad_category',
        'Use "Meals" or "Meals > Rice meals" (max 80 characters each)',
        { max: 80 },
      );
      row.category = undefined;
    }
  }
  row.description = cell('description');
  row.compareAtPriceCentavos = money('compare_at_price');
  row.isAvailable = bool('available');
  row.isKey = bool('is_key');
  row.isFeatured = bool('featured');
  row.trackInventory = bool('track_inventory');

  const tags = cell('dietary_tags');
  if (tags !== undefined) {
    const parts = [
      ...new Set(
        tags
          .split(/[|;]/)
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean),
      ),
    ];
    const bad = parts.filter((t) => !dietaryTagSchema.safeParse(t).success);
    if (bad.length) {
      fail('dietary_tags', 'unknown_tags', `Unknown tag(s): ${bad.join(', ')}`, {
        tags: bad.join(', '),
      });
    } else row.dietaryTags = parts as DietaryTag[];
  }
  const stock = cell('stock');
  if (stock !== undefined) {
    if (!/^\d{1,7}$/.test(stock)) fail('stock', 'not_whole_number', 'Use a whole number 0 or more');
    else row.stock = Number(stock);
  }
  return row;
}

interface ParsedRecord {
  record: Record<string, string>;
  /** `lines`: the line the record ends on. `error`: its cell count differs from the header's. */
  info: { lines: number; error?: { record?: string[] } };
}

/** Path key → id. A subcategory is also found by its own name when no top-level one has it. */
async function categoryIds(tx: Tx, merchantId: string): Promise<Map<string, string>> {
  const all = await tx.category.findMany({
    where: { merchantId },
    select: { id: true, name: true, parent: { select: { name: true } } },
    orderBy: { id: 'asc' },
  });
  const ids = new Map<string, string>();
  const add = (path: string[], id: string) => {
    // Oldest wins when two differ only by case.
    const key = pathKey(path);
    if (!ids.has(key)) ids.set(key, id);
  };
  for (const c of all) if (!c.parent) add([c.name], c.id);
  for (const c of all) {
    if (!c.parent) continue;
    add([c.parent.name, c.name], c.id);
    add([c.name], c.id);
  }
  return ids;
}

/** Parse + validate everything against the current catalog. Never writes. */
export async function parseImport(tx: Tx, merchantId: string, csv: Buffer): Promise<ImportPlan> {
  const errors: ImportRowError[] = [];
  const empty: ImportPlan = {
    rows: [],
    newCategories: [],
    errors,
    summary: { rowCount: 0, invalidRows: 0, created: 0, updated: 0, categoriesCreated: 0 },
  };

  let records: ParsedRecord[];
  try {
    records = parse(csv, {
      bom: true,
      columns: (header: string[]) => header.map((h) => h.trim().toLowerCase()),
      skip_empty_lines: true,
      relax_quotes: false,
      relax_column_count: true,
      info: true,
      to: MAX_IMPORT_ROWS + 1,
    }) as unknown as ParsedRecord[];
  } catch (err) {
    const line = (err as { lines?: number }).lines ?? 1;
    errors.push({
      line,
      column: null,
      code: 'unreadable',
      message: `Unreadable CSV: ${(err as Error).message}`,
    });
    return empty;
  }

  const header = Object.keys(records[0]?.record ?? {});
  const unknown = header.filter((h) => !KNOWN.has(h));
  if (unknown.length) {
    errors.push({
      line: 1,
      column: null,
      code: 'unknown_columns',
      params: { columns: unknown.join(', ') },
      message: `Unknown column(s): ${unknown.join(', ')}`,
    });
  }
  if (records.length === 0) {
    errors.push({
      line: 1,
      column: null,
      code: 'no_rows',
      message: 'The file has no product rows',
    });
  }
  if (records.length > MAX_IMPORT_ROWS) {
    errors.push({
      line: 1,
      column: null,
      code: 'too_many_rows',
      params: { max: MAX_IMPORT_ROWS },
      message: `At most ${MAX_IMPORT_ROWS} rows per file`,
    });
  }
  if (errors.length) return empty;

  const rows = records.map(({ record, info }) => {
    if ((info.error?.record?.length ?? 0) > header.length) {
      errors.push({
        line: info.lines,
        column: null,
        code: 'too_many_cells',
        message: 'Too many columns. Put text that has a comma inside "quotes"',
      });
    }
    return parseRow(record, info.lines, errors);
  });

  const skus = rows.flatMap((r) => (r.sku ? [r.sku] : []));
  const existing = skus.length
    ? await tx.product.findMany({
        where: { merchantId, deletedAt: null, sku: { in: skus } },
        select: {
          id: true,
          sku: true,
          trackInventory: true,
          archivedAt: true,
          _count: { select: { variants: true } },
        },
      })
    : [];
  const bySku = new Map<string, typeof existing>();
  for (const p of existing) {
    if (p.sku) bySku.set(p.sku, [...(bySku.get(p.sku) ?? []), p]);
  }

  const seen = new Map<string, number>();
  for (const row of rows) {
    const { line } = row;
    const match = row.sku ? bySku.get(row.sku) : undefined;
    if (row.sku) {
      const first = seen.get(row.sku);
      if (first !== undefined) {
        errors.push({
          line,
          column: 'sku',
          code: 'duplicate_sku',
          params: { line: first },
          message: `Duplicate SKU (also on line ${first})`,
        });
      } else seen.set(row.sku, line);
      if (match && match.length > 1) {
        errors.push({
          line,
          column: 'sku',
          code: 'sku_ambiguous',
          message: 'SKU matches more than one product',
        });
      }
    }
    const product = match?.length === 1 ? match[0] : undefined;
    row.existingId = product?.id;
    if (product?.archivedAt) {
      errors.push({
        line,
        column: 'sku',
        code: 'archived',
        message: 'This product is archived; restore it first',
      });
    }
    if (!product) {
      // A cell already reported as wrong (a bad price, a name too long) is not also "required".
      const reported = (column: Column) =>
        errors.some((e) => e.line === line && e.column === column);
      if (row.name === undefined && !reported('name')) {
        errors.push({ line, column: 'name', code: 'required', message: 'Required' });
      }
      if (row.priceCentavos === undefined && !reported('price')) {
        errors.push({ line, column: 'price', code: 'required', message: 'Required' });
      }
    }
    if (row.stock !== undefined) {
      const tracked = row.trackInventory ?? product?.trackInventory ?? false;
      if (!tracked) {
        errors.push({
          line,
          column: 'stock',
          code: 'stock_not_tracked',
          message: 'Set track_inventory to true to set stock',
        });
      }
      if (product && product._count.variants > 0) {
        errors.push({
          line,
          column: 'stock',
          code: 'stock_has_variants',
          message: 'This product has variants; set stock per variant in the app',
        });
      }
    }
  }

  const invalid = new Set(errors.map((e) => e.line));
  const good = rows.filter((r) => !invalid.has(r.line));
  const have = await categoryIds(tx, merchantId);
  const newCategories = new Map<string, string>();
  for (const r of good) {
    if (!r.category) continue;
    const path = categoryPath(r.category);
    if (have.has(pathKey(path))) continue;
    for (const part of path.length > 1 ? [path.slice(0, 1), path] : [path]) {
      const key = pathKey(part);
      if (!have.has(key) && !newCategories.has(key)) newCategories.set(key, part.join(' > '));
    }
  }

  errors.sort((a, b) => a.line - b.line);
  const updated = good.filter((r) => r.existingId).length;
  return {
    rows: good,
    newCategories: [...newCategories.values()],
    errors,
    summary: {
      rowCount: rows.length,
      invalidRows: rows.length - good.length,
      created: good.length - updated,
      updated,
      categoriesCreated: newCategories.size,
    },
  };
}

/** Writes a plan's good rows. Runs in the caller's transaction, so it is all-or-nothing. */
export async function applyImport(
  tx: Tx,
  merchantId: string,
  plan: ImportPlan,
  actorUserId: string,
): Promise<void> {
  const last = await tx.category.aggregate({ where: { merchantId }, _max: { sortOrder: true } });
  let catOrder = (last._max.sortOrder ?? -1) + 1;
  const catId = await categoryIds(tx, merchantId);
  for (const cell of plan.newCategories) {
    const path = categoryPath(cell);
    const c = await tx.category.create({
      data: {
        merchantId,
        name: path.at(-1) ?? '',
        parentId: path.length > 1 ? (catId.get(pathKey(path.slice(0, 1))) ?? null) : null,
        sortOrder: catOrder++,
      },
    });
    catId.set(pathKey(path), c.id);
  }

  const lastProduct = await tx.product.aggregate({
    where: { merchantId, deletedAt: null },
    _max: { sortOrder: true },
  });
  let productOrder = (lastProduct._max.sortOrder ?? -1) + 1;

  await lockStock(
    tx,
    plan.rows.flatMap((r) => (r.existingId ? [r.existingId] : [])),
  );
  for (const row of plan.rows) {
    const data = {
      ...(row.name !== undefined ? { name: row.name } : {}),
      ...(row.priceCentavos !== undefined ? { basePriceCentavos: BigInt(row.priceCentavos) } : {}),
      ...(row.sku !== undefined ? { sku: row.sku } : {}),
      ...(row.category !== undefined
        ? { categoryId: catId.get(pathKey(categoryPath(row.category))) ?? null }
        : {}),
      ...(row.description !== undefined ? { description: row.description } : {}),
      ...(row.compareAtPriceCentavos !== undefined
        ? { compareAtPriceCentavos: BigInt(row.compareAtPriceCentavos) }
        : {}),
      ...(row.isAvailable !== undefined ? { isAvailable: row.isAvailable } : {}),
      ...(row.isKey !== undefined ? { isKey: row.isKey } : {}),
      ...(row.isFeatured !== undefined ? { isFeatured: row.isFeatured } : {}),
      ...(row.dietaryTags !== undefined ? { dietaryTags: row.dietaryTags } : {}),
      ...(row.trackInventory !== undefined ? { trackInventory: row.trackInventory } : {}),
    };
    const productId = row.existingId
      ? (
          await tx.product.update({
            where: { id: row.existingId },
            data: { ...data, version: { increment: 1 } },
          })
        ).id
      : (
          await tx.product.create({
            data: {
              ...data,
              merchantId,
              name: row.name ?? '',
              basePriceCentavos: BigInt(row.priceCentavos ?? 0),
              sortOrder: productOrder++,
            },
          })
        ).id;
    await ensureLevels(tx, merchantId, productId);
    if (row.stock !== undefined) {
      await changeStock(tx, {
        merchantId,
        productId,
        variantId: null,
        mode: 'set',
        quantity: row.stock,
        reason: 'adjustment',
        note: 'CSV import',
        actorUserId,
      });
    }
  }
  await catalogChanged(tx, merchantId);
  await syncKeyProductAutoPause(tx, merchantId);
}

const csvCell = (v: string | number | boolean | null): string => {
  if (v === null) return '';
  const s = typeof v === 'string' && UNSAFE_CELL.test(v) ? `'${v}` : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const pesos = (centavos: bigint | null) =>
  centavos === null ? null : `${centavos / 100n}.${String(centavos % 100n).padStart(2, '0')}`;

/**
 * The whole catalog in the import's own columns, so an edited export can be imported again
 * (matched by SKU). Archived products are left out. Options and their prices don't fit in this
 * format: such products show their base price and no stock.
 */
export async function exportCatalog(tx: Tx, merchantId: string): Promise<string> {
  const lines = [CATALOG_IMPORT_COLUMNS.join(',')];
  let after: string | undefined;
  for (;;) {
    const rows = await tx.product.findMany({
      where: { merchantId, deletedAt: null, archivedAt: null },
      include: {
        category: { select: { name: true, parent: { select: { name: true } } } },
        inventoryLevels: { where: { variantId: null }, select: { quantity: true } },
        _count: { select: { variants: true } },
      },
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      take: 500,
      ...(after ? { cursor: { id: after }, skip: 1 } : {}),
    });
    for (const p of rows) {
      const cells: Record<Column, string | number | boolean | null> = {
        name: p.name,
        price: pesos(p.basePriceCentavos),
        sku: p.sku,
        category: p.category
          ? [p.category.parent?.name, p.category.name].filter(Boolean).join(' > ')
          : null,
        description: p.description,
        compare_at_price: pesos(p.compareAtPriceCentavos),
        available: p.isAvailable,
        is_key: p.isKey,
        featured: p.isFeatured,
        dietary_tags: p.dietaryTags.join('|'),
        track_inventory: p.trackInventory,
        stock:
          p.trackInventory && p._count.variants === 0
            ? (p.inventoryLevels[0]?.quantity ?? 0)
            : null,
      };
      lines.push(CATALOG_IMPORT_COLUMNS.map((c) => csvCell(cells[c])).join(','));
    }
    after = rows.at(-1)?.id;
    if (rows.length < 500) break;
  }
  // The mark makes Excel read ₱ and ñ correctly.
  return `\ufeff${lines.join('\r\n')}\r\n`;
}
