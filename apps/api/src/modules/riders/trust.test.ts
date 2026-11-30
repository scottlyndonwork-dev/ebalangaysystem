import { describe, expect, it } from 'vitest';
import { computeTrustScore, NEUTRAL_TRUST_SCORE, type TrustMetrics } from './trust.js';

const base: TrustMetrics = {
  offers: 20,
  accepted: 20,
  delivered: 20,
  failed: 0,
  ratingAverage: 5,
  ratingCount: 10,
};

describe('computeTrustScore', () => {
  it('keeps the neutral score below the minimum offers', () => {
    expect(computeTrustScore({ ...base, offers: 9, accepted: 9 }, 10)).toBe(NEUTRAL_TRUST_SCORE);
    expect(computeTrustScore({ ...base, offers: 0, accepted: 0 }, 0)).toBe(NEUTRAL_TRUST_SCORE);
  });

  it('is 100 for a perfect record', () => {
    expect(computeTrustScore(base, 10)).toBe(100);
  });

  it('weights acceptance 40%, completion 30%, rating 30%', () => {
    // 0.4*0.5 + 0.3*0.8 + 0.3*0.8 = 0.68
    expect(
      computeTrustScore(
        { offers: 20, accepted: 10, delivered: 8, failed: 2, ratingAverage: 4, ratingCount: 5 },
        10,
      ),
    ).toBe(68);
  });

  it('treats no finished jobs as full completion and no ratings as 2.5/5', () => {
    // 0.4*0 + 0.3*1 + 0.3*0.5 = 0.45
    expect(
      computeTrustScore(
        { offers: 10, accepted: 0, delivered: 0, failed: 0, ratingAverage: 0, ratingCount: 0 },
        10,
      ),
    ).toBe(45);
  });
});
