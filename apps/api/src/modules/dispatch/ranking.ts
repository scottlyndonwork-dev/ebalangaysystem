import { isOpenAt } from '@ebalangay/shared';
import type { PeakWindow } from './settings.js';

export interface DispatchCandidate {
  riderId: string;
  /** Straight-line distance from the rider's last ping to the store. */
  distanceM: number;
  /** 0-5 average. */
  rating: number;
  activeDeliveries: number;
  /** Effective score (override already applied), 0-100. */
  trustScore: number;
}

export interface RankOptions {
  bandM: number;
  peak: boolean;
  peakTrustMin: number;
  /** Ranked first regardless of distance (re-offer of a re-planned batch to the same rider). */
  preferRiderId?: string | null;
}

export interface RankedCandidate extends DispatchCandidate {
  /** 1-based. */
  rank: number;
  band: number;
  boosted: boolean;
}

/** An admin override wins over the nightly score. */
export const effectiveTrustScore = (score: number, override: number | null | undefined) =>
  override ?? score;

/** Are we inside a peak window (Manila time, any day)? */
export function isPeakTime(windows: readonly PeakWindow[], now: Date): boolean {
  const slots = windows.flatMap((w) =>
    [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ dayOfWeek, opensAt: w.start, closesAt: w.end })),
  );
  return isOpenAt(slots, now);
}

/**
 * Order: preferred rider, then distance band (nearer first; trusted riders move up one band at
 * peak), then rating (higher first), then fewest active deliveries, then exact distance, then
 * rider id so the result is deterministic.
 */
export function rankCandidates(
  candidates: readonly DispatchCandidate[],
  opts: RankOptions,
): RankedCandidate[] {
  const banded = candidates.map((c) => {
    const raw = Math.floor(Math.max(0, c.distanceM) / opts.bandM);
    const boosted = opts.peak && c.trustScore >= opts.peakTrustMin && raw > 0;
    return { ...c, band: boosted ? raw - 1 : raw, boosted };
  });
  banded.sort((a, b) => {
    const pa = a.riderId === opts.preferRiderId ? 0 : 1;
    const pb = b.riderId === opts.preferRiderId ? 0 : 1;
    return (
      pa - pb ||
      a.band - b.band ||
      b.rating - a.rating ||
      a.activeDeliveries - b.activeDeliveries ||
      a.distanceM - b.distanceM ||
      (a.riderId < b.riderId ? -1 : a.riderId > b.riderId ? 1 : 0)
    );
  });
  return banded.map((c, i) => ({ ...c, rank: i + 1 }));
}
