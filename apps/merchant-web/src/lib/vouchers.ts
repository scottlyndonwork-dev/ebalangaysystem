import {
  addManilaDays,
  type Centavos,
  type CreateVoucherInput,
  manilaDateKey,
  type MerchantVoucher,
  type UpdateVoucherInput,
  type VoucherSegment,
} from '@ebalangay/shared';
import { instant, manilaTime, nextQuarterHour, parsePercent } from './discounts';

export const VOUCHERS_PER_PAGE = 20;
export const VOUCHER_FILTERS = ['all', 'active', 'paused'] as const;
export type VoucherFilter = (typeof VOUCHER_FILTERS)[number];
export const VOUCHER_SEGMENTS: readonly VoucherSegment[] = [
  'everyone',
  'new_customers',
  'lapsed',
  'loyal',
  'followers',
];

/** What the customer would see right now. */
export type VoucherState = 'paused' | 'usedUp' | 'ended' | 'scheduled' | 'running';
export function voucherState(v: MerchantVoucher, now = new Date()): VoucherState {
  if (!v.isActive) return 'paused';
  if (v.usageLimit !== null && v.usedCount >= v.usageLimit) return 'usedUp';
  if (Date.parse(v.endsAt) <= now.getTime()) return 'ended';
  return Date.parse(v.startsAt) > now.getTime() ? 'scheduled' : 'running';
}

export interface VoucherForm {
  code: string;
  title: string;
  description: string;
  kind: 'fixed' | 'percent' | 'free_delivery';
  amount: Centavos | null;
  percent: string;
  /** Cap on a percent or free-delivery discount; null = none. */
  maxDiscount: Centavos | null;
  minSpend: Centavos | null;
  usageLimit: number | null;
  perUserLimit: number | null;
  segment: VoucherSegment;
  isPublic: boolean;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
}

export type VoucherProblem =
  'code' | 'title' | 'amount' | 'percent' | 'perUser' | 'usageLimit' | 'window' | 'past';

export function newVoucherForm(now = new Date()): VoucherForm {
  const start = nextQuarterHour(now);
  return {
    code: '',
    title: '',
    description: '',
    kind: 'fixed',
    amount: null,
    percent: '10',
    maxDiscount: null,
    minSpend: null,
    usageLimit: null,
    perUserLimit: 1,
    segment: 'everyone',
    isPublic: true,
    startDate: manilaDateKey(start),
    startTime: manilaTime(start),
    endDate: manilaDateKey(addManilaDays(start, 30)),
    endTime: '23:59',
  };
}

export function voucherForm(v: MerchantVoucher): VoucherForm {
  const start = new Date(v.startsAt);
  const end = new Date(v.endsAt);
  return {
    code: v.code,
    title: v.title,
    description: v.description ?? '',
    kind: v.discountType,
    amount: v.discountType === 'fixed' ? v.amountCentavos : null,
    percent: v.discountType === 'percent' ? String(v.percentBps / 100) : '',
    maxDiscount: v.discountType === 'fixed' ? null : v.maxDiscountCentavos,
    minSpend: v.minSpendCentavos || null,
    usageLimit: v.usageLimit,
    perUserLimit: v.perUserLimit,
    segment: v.segment,
    isPublic: v.isPublic,
    startDate: manilaDateKey(start),
    startTime: manilaTime(start),
    endDate: manilaDateKey(end),
    endTime: manilaTime(end),
  };
}

/** The whole voucher as the API takes it, or the first thing wrong with the form. */
export function toVoucherInput(
  f: VoucherForm,
  now = new Date(),
): { input: CreateVoucherInput } | { problem: VoucherProblem } {
  const code = f.code.trim().toUpperCase();
  if (!/^[A-Z0-9]{3,32}$/.test(code)) return { problem: 'code' };
  const title = f.title.trim();
  if (title.length < 3 || title.length > 120) return { problem: 'title' };
  if (f.perUserLimit === null || f.perUserLimit < 1 || f.perUserLimit > 100) {
    return { problem: 'perUser' };
  }
  if (f.usageLimit !== null && (f.usageLimit < 1 || f.usageLimit > 1_000_000)) {
    return { problem: 'usageLimit' };
  }
  const startsAt = instant(f.startDate, f.startTime);
  const endsAt = instant(f.endDate, f.endTime);
  if (!startsAt || !endsAt || Date.parse(endsAt) <= Date.parse(startsAt)) {
    return { problem: 'window' };
  }
  if (Date.parse(endsAt) <= now.getTime()) return { problem: 'past' };
  const base = {
    code,
    title,
    description: f.description.trim() || null,
    minSpendCentavos: f.minSpend ?? 0,
    startsAt,
    endsAt,
    usageLimit: f.usageLimit,
    perUserLimit: f.perUserLimit,
    segment: f.segment,
    isPublic: f.isPublic,
  };
  if (f.kind === 'fixed') {
    if (!(f.amount && f.amount > 0)) return { problem: 'amount' };
    return { input: { ...base, discountType: 'fixed', amountCentavos: f.amount } };
  }
  const maxDiscountCentavos = f.maxDiscount && f.maxDiscount > 0 ? f.maxDiscount : null;
  if (f.kind === 'percent') {
    const percentBps = parsePercent(f.percent, 100, 10_000);
    if (percentBps === null) return { problem: 'percent' };
    return { input: { ...base, discountType: 'percent', percentBps, maxDiscountCentavos } };
  }
  return { input: { ...base, discountType: 'free_delivery', maxDiscountCentavos } };
}

/** Only what may change once made: the discount itself never does. */
export function voucherChanges(v: MerchantVoucher, f: VoucherForm): UpdateVoucherInput | null {
  const out: UpdateVoucherInput = {};
  const title = f.title.trim();
  const description = f.description.trim() || null;
  const endsAt = instant(f.endDate, f.endTime);
  if (!endsAt) return null;
  if (title !== v.title) out.title = title;
  if (description !== v.description) out.description = description;
  if (endsAt !== v.endsAt) out.endsAt = endsAt;
  if (f.usageLimit !== v.usageLimit) out.usageLimit = f.usageLimit;
  if (f.isPublic !== v.isPublic) out.isPublic = f.isPublic;
  return out;
}
