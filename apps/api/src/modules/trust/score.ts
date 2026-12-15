/** Trust Score formulas: shares of 0-1 times weights that add up to 100. */

export const NEUTRAL_TRUST_SCORE = 50;

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const rate = (part: number, whole: number, none = 0) => (whole > 0 ? part / whole : none);

function weighted(parts: [weight: number, share: number][]): number {
  const sum = parts.reduce((n, [w, share]) => n + w * clamp(share), 0);
  // Float noise (72.4999999) must not decide a point.
  return Math.round(Number(sum.toFixed(6)));
}

const ratingShare = (average: number, count: number) => (count > 0 ? average / 5 : 0.5);
/** 1 without disputes, 0 once `limit` of the delivered orders were disputed. */
const disputeShare = (disputed: number, delivered: number, limit: number) =>
  1 - rate(disputed, delivered) / limit;

export interface CustomerMetrics {
  delivered: number;
  /** Cancelled by the customer. */
  cancelled: number;
  /** Failed at the door because of the customer. */
  failed: number;
  /** Delivered orders with a refund. */
  refunded: number;
  accountDays: number;
}

/** 50 completion, 20 cancellations, 10 disputes, 20 tenure. Nobody rates customers. */
export function customerTrustScore(
  m: CustomerMetrics,
  s: { minOrders: number; tenureDays: number },
): number {
  const finished = m.delivered + m.cancelled + m.failed;
  if (finished < s.minOrders) return NEUTRAL_TRUST_SCORE;
  return weighted([
    [50, rate(m.delivered, m.delivered + m.failed, 1)],
    [20, 1 - rate(m.cancelled, finished)],
    // The first refund is normal bad luck; a quarter of all orders is not.
    [10, disputeShare(Math.max(0, m.refunded - 1), m.delivered, 0.25)],
    [20, m.accountDays / s.tenureDays],
  ]);
}

export interface MerchantMetrics {
  delivered: number;
  /** Cancelled by the store. */
  cancelled: number;
  /** Never accepted, so the system cancelled them. */
  missed: number;
  /** Orders refunded at the store's cost. */
  refunded: number;
  ratingAverage: number;
  ratingCount: number;
  accountDays: number;
}

/** 30 completion, 20 cancellations, 15 disputes, 25 ratings, 10 tenure. */
export function merchantTrustScore(
  m: MerchantMetrics,
  s: { minOrders: number; tenureDays: number },
): number {
  const finished = m.delivered + m.cancelled + m.missed;
  if (finished < s.minOrders) return NEUTRAL_TRUST_SCORE;
  return weighted([
    [30, rate(m.delivered, finished)],
    // All gone at 20% cancelled.
    [20, 1 - rate(m.cancelled, finished) * 5],
    [15, disputeShare(m.refunded, m.delivered, 0.1)],
    [25, ratingShare(m.ratingAverage, m.ratingCount)],
    [10, m.accountDays / s.tenureDays],
  ]);
}

export interface RiderMetrics {
  /** Offers the rider answered or let expire (withdrawn offers don't count). */
  offers: number;
  accepted: number;
  delivered: number;
  /** Failed because of the rider. */
  failed: number;
  /** Orders refunded at the rider's cost. */
  refunded: number;
  ratingAverage: number;
  ratingCount: number;
  accountDays: number;
}

/** 35 acceptance, 25 completion, 25 ratings, 10 disputes, 5 tenure. Riders can't cancel jobs. */
export function riderTrustScore(
  m: RiderMetrics,
  s: { minOffers: number; tenureDays: number },
): number {
  if (m.offers < Math.max(s.minOffers, 1)) return NEUTRAL_TRUST_SCORE;
  return weighted([
    [35, m.accepted / m.offers],
    [25, rate(m.delivered, m.delivered + m.failed, 1)],
    [25, ratingShare(m.ratingAverage, m.ratingCount)],
    [10, disputeShare(m.refunded, m.delivered, 0.1)],
    [5, m.accountDays / s.tenureDays],
  ]);
}
