import { describe, expect, it } from 'vitest';
import {
  type CustomerMetrics,
  customerTrustScore,
  type MerchantMetrics,
  merchantTrustScore,
  type RiderMetrics,
  riderTrustScore,
} from './score.js';

describe('customerTrustScore', () => {
  const base: CustomerMetrics = {
    delivered: 10,
    cancelled: 0,
    failed: 0,
    refunded: 0,
    accountDays: 180,
  };
  const score = (m: Partial<CustomerMetrics>) =>
    customerTrustScore({ ...base, ...m }, { minOrders: 3, tenureDays: 180 });

  it('is neutral below the minimum orders and 100 for a perfect record', () => {
    expect(score({ delivered: 2 })).toBe(50);
    expect(score({})).toBe(100);
    expect(score({ accountDays: 2000 })).toBe(100);
  });

  it('starts a perfect new customer at 80: the high limit takes time', () => {
    expect(score({ delivered: 3, accountDays: 0 })).toBe(80);
    expect(score({ delivered: 3, accountDays: 45 })).toBe(85);
  });

  it('drops with failed deliveries, cancellations and repeated refunds', () => {
    // 50 * 1/3 + 20 + 10 + 0
    expect(score({ delivered: 1, failed: 2, accountDays: 0 })).toBe(47);
    // 50 + 20 * 0.5 + 10 + 20
    expect(score({ delivered: 5, cancelled: 5 })).toBe(90);
    expect(score({ refunded: 1 })).toBe(100);
    // 10 * (1 - 0.1 / 0.25) = 6
    expect(score({ refunded: 2 })).toBe(96);
    expect(score({ refunded: 10 })).toBe(90);
    expect(score({ delivered: 0, failed: 3, accountDays: 0 })).toBe(30);
  });
});

describe('merchantTrustScore', () => {
  const base: MerchantMetrics = {
    delivered: 100,
    cancelled: 0,
    missed: 0,
    refunded: 0,
    ratingAverage: 5,
    ratingCount: 20,
    accountDays: 180,
  };
  const score = (m: Partial<MerchantMetrics>) =>
    merchantTrustScore({ ...base, ...m }, { minOrders: 10, tenureDays: 180 });

  it('is neutral below the minimum orders and 100 for a perfect record', () => {
    expect(score({ delivered: 9 })).toBe(50);
    expect(score({})).toBe(100);
  });

  it('weighs missed and cancelled orders, refunds, ratings and tenure', () => {
    // 30 * 0.9 + 20 * 0.5 + 15 + 25 + 10
    expect(score({ delivered: 90, cancelled: 10 })).toBe(87);
    // 30 * 0.9 + 20 + 15 + 25 + 10
    expect(score({ delivered: 90, missed: 10 })).toBe(97);
    // 15 * (1 - 0.05 / 0.1) = 7.5
    expect(score({ refunded: 5 })).toBe(93);
    expect(score({ refunded: 50 })).toBe(85);
    expect(score({ ratingAverage: 4 })).toBe(95);
    expect(score({ ratingCount: 0, ratingAverage: 0 })).toBe(88);
    expect(score({ accountDays: 0 })).toBe(90);
  });
});

describe('riderTrustScore', () => {
  const base: RiderMetrics = {
    offers: 20,
    accepted: 20,
    delivered: 20,
    failed: 0,
    refunded: 0,
    ratingAverage: 5,
    ratingCount: 10,
    accountDays: 180,
  };
  const score = (m: Partial<RiderMetrics>, minOffers = 10) =>
    riderTrustScore({ ...base, ...m }, { minOffers, tenureDays: 180 });

  it('is neutral below the minimum offers and 100 for a perfect record', () => {
    expect(score({ offers: 9, accepted: 9 })).toBe(50);
    expect(score({ offers: 0, accepted: 0 }, 0)).toBe(50);
    expect(score({})).toBe(100);
  });

  it('weighs acceptance, completion, ratings, refunds and tenure', () => {
    // 35 * 0.5 + 25 * 0.8 + 25 * 0.8 + 10 + 5 = 72.5
    expect(score({ accepted: 10, delivered: 8, failed: 2, ratingAverage: 4 })).toBe(73);
    expect(score({ refunded: 1 })).toBe(95);
    expect(score({ refunded: 2 })).toBe(90);
    expect(score({ accountDays: 0 })).toBe(95);
  });

  it('treats no finished jobs as full completion and no ratings as 2.5/5', () => {
    // 0 + 25 + 12.5 + 10 + 0
    const none = { accepted: 0, delivered: 0, ratingAverage: 0, ratingCount: 0, accountDays: 0 };
    expect(score(none)).toBe(48);
  });
});
