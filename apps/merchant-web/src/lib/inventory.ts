import type { StockMovement, UpdateStockInput } from '@ebalangay/shared';
import { z } from 'zod';

export const INVENTORY_TABS = ['levels', 'movements', 'report'] as const;
export type InventoryTab = (typeof INVENTORY_TABS)[number];

export const inventoryPath = (storeId: string, tab: InventoryTab): string =>
  `/s/${storeId}/inventory${tab === 'levels' ? '' : `/${tab}`}`;
export const stockHistoryPath = (storeId: string, productId: string): string =>
  `${inventoryPath(storeId, 'movements')}?product=${encodeURIComponent(productId)}`;

export const STOCK_ROWS_PER_PAGE = 25;

/** One stock count: a product, or one of its variants. */
interface StockUnit {
  productId: string;
  productName: string;
  variantId: string | null;
  variantName: string | null;
}
export const unitKey = (u: Pick<StockUnit, 'productId' | 'variantId'>): string =>
  `${u.productId}:${u.variantId ?? ''}`;
export const unitName = (u: Pick<StockUnit, 'productName' | 'variantName'>): string =>
  u.variantName ? `${u.productName} (${u.variantName})` : u.productName;

/** What a person can record by hand, most common first. */
export const STOCK_REASONS = ['restock', 'walk_in', 'waste', 'return', 'adjustment'] as const;
export type StockReason = (typeof STOCK_REASONS)[number];

const MAX_COUNT = 1_000_000;
const TAKES_OUT: readonly StockReason[] = ['walk_in', 'waste'];

export type StockProblem = 'count' | 'counted' | 'tooMany' | 'moreThanStock';

export const stockFormSchema = z
  .object({
    reason: z.enum(STOCK_REASONS),
    count: z.number().int().nullable(),
    note: z.string().trim().max(200),
  })
  .superRefine(({ reason, count }, ctx) => {
    const fail = (message: StockProblem) =>
      ctx.addIssue({ code: 'custom', path: ['count'], message });
    if (reason === 'adjustment') {
      if (count === null) fail('counted');
    } else if (!count) fail('count');
    if (count !== null && count > MAX_COUNT) fail('tooMany');
  });
export type StockFormValues = z.output<typeof stockFormSchema>;

/** Low-stock level; null (left empty) is refused. */
export const alertFormSchema = z.object({
  level: z
    .number()
    .int()
    .nullable()
    .refine((n) => n !== null, { message: 'counted' satisfies StockProblem })
    .refine((n) => n === null || n <= MAX_COUNT, { message: 'tooMany' satisfies StockProblem }),
});

/** What will be left; below 0 when more is taken out than there is. */
export function stockAfter(reason: StockReason, count: number, now: number): number {
  if (reason === 'adjustment') return count;
  return TAKES_OUT.includes(reason) ? now - count : now + count;
}

/** A correction states what was counted; everything else moves stock, whatever it is by now. */
export function toStockInput(form: StockFormValues, variantId: string | null): UpdateStockInput {
  const count = form.count ?? 0;
  return {
    variantId,
    mode: form.reason === 'adjustment' ? 'set' : 'adjust',
    quantity: TAKES_OUT.includes(form.reason) ? -count : count,
    reason: form.reason,
    ...(form.note ? { note: form.note } : {}),
  };
}

/** Moves nothing, so a sale made in the meantime is not undone. */
export const toAlertInput = (level: number, variantId: string | null): UpdateStockInput => ({
  variantId,
  mode: 'adjust',
  quantity: 0,
  reason: 'adjustment',
  lowStockThreshold: level,
});

/** "+5" or "−3". */
export const signed = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');

/** Notes the API writes by itself, which are shown translated. */
export function systemNote(note: StockMovement['note']): 'opening' | 'csv' | null {
  if (note === 'Opening stock') return 'opening';
  return note === 'CSV import' ? 'csv' : null;
}
