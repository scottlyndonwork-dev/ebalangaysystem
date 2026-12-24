import {
  type CreateStoreFlashSaleInput,
  type FlashSaleItemsInput,
  type FlashSaleStatus,
  manilaDateKey,
  type MerchantFlashSale,
} from '@ebalangay/shared';
import { instant, manilaTime, nextQuarterHour, parsePercent } from './discounts';

export const SALES_PER_PAGE = 20;
export const SALE_FILTERS = ['all', 'live', 'scheduled', 'ended', 'cancelled'] as const;
export type SaleFilter = (typeof SALE_FILTERS)[number];
/** Same bounds as the API: 1% to 90%, one discount for all of a store's items. */
export const SALE_MIN_BPS = 100;
export const SALE_MAX_BPS = 9_000;
export const SALE_MAX_ITEMS = 100;

export interface SaleItemsForm {
  percent: string;
  products: { id: string; name: string }[];
}
export type SaleItemsProblem = 'percent' | 'minPercent' | 'products';

export interface FlashSaleForm extends SaleItemsForm {
  name: string;
  description: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
}
export type FlashSaleProblem = SaleItemsProblem | 'name' | 'window' | 'past';

/** Starts at the next quarter hour and runs three hours. */
export function newFlashSaleForm(now = new Date()): FlashSaleForm {
  const start = nextQuarterHour(now);
  const end = new Date(start.getTime() + 3 * 3_600_000);
  return {
    name: '',
    description: '',
    percent: '20',
    products: [],
    startDate: manilaDateKey(start),
    startTime: manilaTime(start),
    endDate: manilaDateKey(end),
    endTime: manilaTime(end),
  };
}

export const saleItemsForm = (s: MerchantFlashSale): SaleItemsForm => ({
  percent: s.items
    ? String(s.items.discountBps / 100)
    : String(Math.max(s.minDiscountBps, 2_000) / 100),
  products: s.items?.products ?? [],
});

export function toSaleItemsInput(
  f: SaleItemsForm,
  minBps = SALE_MIN_BPS,
): { input: FlashSaleItemsInput } | { problem: SaleItemsProblem } {
  const discountBps = parsePercent(f.percent, SALE_MIN_BPS, SALE_MAX_BPS);
  if (discountBps === null) return { problem: 'percent' };
  if (discountBps < minBps) return { problem: 'minPercent' };
  if (!f.products.length || f.products.length > SALE_MAX_ITEMS) return { problem: 'products' };
  return { input: { discountBps, productIds: f.products.map((p) => p.id) } };
}

export function toFlashSaleInput(
  f: FlashSaleForm,
  now = new Date(),
): { input: CreateStoreFlashSaleInput } | { problem: FlashSaleProblem } {
  const name = f.name.trim();
  if (name.length < 3 || name.length > 80) return { problem: 'name' };
  const items = toSaleItemsInput(f);
  if ('problem' in items) return items;
  const startsAt = instant(f.startDate, f.startTime);
  const endsAt = instant(f.endDate, f.endTime);
  if (!startsAt || !endsAt || Date.parse(endsAt) <= Date.parse(startsAt)) {
    return { problem: 'window' };
  }
  if (Date.parse(endsAt) <= now.getTime()) return { problem: 'past' };
  return {
    input: {
      name,
      description: f.description.trim() || null,
      startsAt,
      endsAt,
      ...items.input,
    },
  };
}

export const isOpen = (status: FlashSaleStatus) => status === 'live' || status === 'scheduled';

/** Platform sales: stores join or change items until joinBy (or the start). */
export const canJoin = (s: MerchantFlashSale, now = Date.now()) =>
  isOpen(s.status) && Date.parse(s.joinBy ?? s.startsAt) > now;

/** Time left split for display; null once it has passed. */
export function timeLeft(
  untilMs: number,
  nowMs: number,
): { d: number; h: number; m: number; s: number } | null {
  const left = Math.floor((untilMs - nowMs) / 1000);
  if (left <= 0) return null;
  return {
    d: Math.floor(left / 86_400),
    h: Math.floor((left % 86_400) / 3_600),
    m: Math.floor((left % 3_600) / 60),
    s: left % 60,
  };
}
