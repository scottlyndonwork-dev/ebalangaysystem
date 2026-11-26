import { describe, expect, it } from 'vitest';
import {
  type DispatchCandidate,
  effectiveTrustScore,
  isPeakTime,
  rankCandidates,
  type RankOptions,
} from './ranking.js';
import { DEFAULT_DISPATCH_SETTINGS } from './settings.js';

const c = (riderId: string, over: Partial<DispatchCandidate> = {}): DispatchCandidate => ({
  riderId,
  distanceM: 1000,
  rating: 4.5,
  activeDeliveries: 0,
  trustScore: 50,
  ...over,
});
const offPeak: RankOptions = { bandM: 500, peak: false, peakTrustMin: 70 };
const peak: RankOptions = { ...offPeak, peak: true };
const ids = (r: { riderId: string }[]) => r.map((x) => x.riderId);

describe('rankCandidates', () => {
  it('ranks by distance band, then rating, then load, then exact distance', () => {
    const ranked = rankCandidates(
      [
        c('far', { distanceM: 600, rating: 5 }),
        c('near-low', { distanceM: 400, rating: 4.0 }),
        c('near-high', { distanceM: 450, rating: 4.9 }),
        c('near-high-busy', { distanceM: 100, rating: 4.9, activeDeliveries: 1 }),
      ],
      offPeak,
    );
    expect(ids(ranked)).toEqual(['near-high', 'near-high-busy', 'near-low', 'far']);
    expect(ranked.map((r) => r.rank)).toEqual([1, 2, 3, 4]);
  });

  it('breaks full ties by distance, then rider id', () => {
    const ranked = rankCandidates(
      [c('b', { distanceM: 200 }), c('a', { distanceM: 200 }), c('z', { distanceM: 150 })],
      offPeak,
    );
    expect(ids(ranked)).toEqual(['z', 'a', 'b']);
  });

  it('moves trusted riders up one band at peak only', () => {
    const riders = [
      c('near', { distanceM: 300, rating: 4.5 }),
      c('trusted', { distanceM: 700, rating: 4.8, trustScore: 80 }),
    ];
    expect(ids(rankCandidates(riders, offPeak))).toEqual(['near', 'trusted']);
    const atPeak = rankCandidates(riders, peak);
    expect(ids(atPeak)).toEqual(['trusted', 'near']);
    expect(atPeak[0]).toMatchObject({ band: 0, boosted: true });
  });

  it('does not boost below band 0 or below the trust threshold', () => {
    const ranked = rankCandidates(
      [c('t0', { distanceM: 100, trustScore: 90 }), c('t69', { distanceM: 700, trustScore: 69 })],
      peak,
    );
    expect(ranked.map((r) => [r.riderId, r.band, r.boosted])).toEqual([
      ['t0', 0, false],
      ['t69', 1, false],
    ]);
  });

  it('puts the preferred rider first', () => {
    const ranked = rankCandidates(
      [c('near', { distanceM: 50 }), c('same', { distanceM: 2500, rating: 3 })],
      { ...offPeak, preferRiderId: 'same' },
    );
    expect(ids(ranked)).toEqual(['same', 'near']);
  });

  it('handles an empty list', () => {
    expect(rankCandidates([], offPeak)).toEqual([]);
  });
});

describe('isPeakTime', () => {
  const windows = DEFAULT_DISPATCH_SETTINGS.dispatchPeakWindows;
  // Manila = UTC+8
  it.each([
    ['2026-11-18T04:00:00Z', true], // 12:00
    ['2026-11-18T02:00:00Z', false], // 10:00
    ['2026-11-18T05:30:00Z', false], // 13:30 (end is exclusive)
    ['2026-11-22T12:00:00Z', true], // Sunday 20:00
  ])('%s -> %s', (iso, expected) => {
    expect(isPeakTime(windows, new Date(iso))).toBe(expected);
  });

  it('supports windows past midnight', () => {
    const late = [{ start: '23:00', end: '01:00' }];
    expect(isPeakTime(late, new Date('2026-11-18T16:30:00Z'))).toBe(true); // 00:30
    expect(isPeakTime(late, new Date('2026-11-18T17:30:00Z'))).toBe(false); // 01:30
  });
});

describe('effectiveTrustScore', () => {
  it('prefers the override', () => {
    expect(effectiveTrustScore(40, 90)).toBe(90);
    expect(effectiveTrustScore(40, 0)).toBe(0);
    expect(effectiveTrustScore(40, null)).toBe(40);
  });
});
