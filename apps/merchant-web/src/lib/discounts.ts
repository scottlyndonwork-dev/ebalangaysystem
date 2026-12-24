import {
  addManilaDays,
  type Centavos,
  type CreateDiscountInput,
  type Discount,
  discountIssues,
  type DiscountStatus,
  MAX_DISCOUNT_BPS,
  manilaDateKey,
  manilaWallTimeToUtc,
  minutesSinceManilaMidnight,
  type UpdateDiscountInput,
} from '@ebalangay/shared';

export const DISCOUNTS_PER_PAGE = 20;
export const DISCOUNT_FILTERS = ['all', 'live', 'scheduled', 'ended', 'cancelled'] as const;
export type DiscountFilter = (typeof DISCOUNT_FILTERS)[number];

export interface DiscountForm {
  name: string;
  kind: 'percent' | 'amount';
  /** Whole percent as typed. */
  percent: string;
  amount: Centavos | null;
  scope: 'store' | 'products';
  products: { id: string; name: string }[];
  /** Manila "YYYY-MM-DD" and "HH:mm". */
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
}

export type DiscountProblem = 'name' | 'percent' | 'amount' | 'products' | 'window' | 'past';

const pad = (n: number) => String(n).padStart(2, '0');
const timeOf = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
export const manilaTime = (d: Date) => timeOf(minutesSinceManilaMidnight(d));
export const MAX_PERCENT = MAX_DISCOUNT_BPS / 100;

/** Starts at the next quarter hour and runs a week, to 11:59 PM. */
export const nextQuarterHour = (now = new Date()) =>
  new Date(Math.ceil(now.getTime() / 900_000) * 900_000);

export function newDiscountForm(now = new Date()): DiscountForm {
  const start = nextQuarterHour(now);
  return {
    name: '',
    kind: 'percent',
    percent: '10',
    amount: null,
    scope: 'store',
    products: [],
    startDate: manilaDateKey(start),
    startTime: manilaTime(start),
    endDate: manilaDateKey(addManilaDays(start, 7)),
    endTime: '23:59',
  };
}

export function discountForm(d: Discount): DiscountForm {
  const start = new Date(d.startsAt);
  const end = new Date(d.endsAt);
  return {
    name: d.name,
    kind: d.percentBps === null ? 'amount' : 'percent',
    percent: d.percentBps === null ? '' : String(d.percentBps / 100),
    amount: d.amountCentavos,
    scope: d.scope,
    products: d.products,
    startDate: manilaDateKey(start),
    startTime: manilaTime(start),
    endDate: manilaDateKey(end),
    endTime: manilaTime(end),
  };
}

/** A Manila date and time as an ISO instant, or null when either is not valid. */
export const instant = (date: string, time: string): string | null => {
  try {
    return manilaWallTimeToUtc(date, time).toISOString();
  } catch {
    return null;
  }
};

/** The whole discount as the API takes it, or the first thing wrong with the form. */
export function toDiscountInput(
  f: DiscountForm,
  now = new Date(),
): { input: CreateDiscountInput & { productIds: string[] } } | { problem: DiscountProblem } {
  const name = f.name.trim();
  if (name.length < 3 || name.length > 80) return { problem: 'name' };
  const percent = Number(f.percent);
  // Up to two decimals, e.g. 12.5%.
  const bps = Math.round(percent * 100);
  if (
    f.kind === 'percent' &&
    (!/^\d+(\.\d{1,2})?$/.test(f.percent.trim()) || bps < 100 || bps > MAX_DISCOUNT_BPS)
  ) {
    return { problem: 'percent' };
  }
  if (f.kind === 'amount' && !(f.amount && f.amount > 0)) return { problem: 'amount' };
  const startsAt = instant(f.startDate, f.startTime);
  const endsAt = instant(f.endDate, f.endTime);
  if (!startsAt || !endsAt) return { problem: 'window' };
  if (Date.parse(endsAt) <= now.getTime()) return { problem: 'past' };
  const input = {
    name,
    scope: f.scope,
    productIds: f.scope === 'products' ? f.products.map((p) => p.id) : [],
    percentBps: f.kind === 'percent' ? bps : null,
    amountCentavos: f.kind === 'amount' ? f.amount : null,
    startsAt,
    endsAt,
  };
  const [issue] = discountIssues(input);
  if (issue) return { problem: issue.path === 'productIds' ? 'products' : 'window' };
  return { input };
}

/** Only what changed; a running discount sends only its name and end. */
export function discountChanges(
  d: Discount,
  input: CreateDiscountInput & { productIds: string[] },
): UpdateDiscountInput {
  const out: UpdateDiscountInput = {};
  if (input.name !== d.name) out.name = input.name;
  if (input.endsAt !== d.endsAt) out.endsAt = input.endsAt;
  if (d.status === 'live') return out;
  if (input.startsAt !== d.startsAt) out.startsAt = input.startsAt;
  if (input.scope !== d.scope) out.scope = input.scope;
  if (input.productIds.join() !== d.productIds.join()) out.productIds = input.productIds;
  if ((input.percentBps ?? null) !== d.percentBps) out.percentBps = input.percentBps ?? null;
  if ((input.amountCentavos ?? null) !== d.amountCentavos) {
    out.amountCentavos = input.amountCentavos ?? null;
  }
  return out;
}

export const canChange = (status: DiscountStatus) => status === 'live' || status === 'scheduled';

/** Whole or two-decimal percent as basis points, or null when not in [minBps, maxBps]. */
export function parsePercent(text: string, minBps: number, maxBps: number): number | null {
  const t = text.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const bps = Math.round(Number(t) * 100);
  return bps >= minBps && bps <= maxBps ? bps : null;
}
