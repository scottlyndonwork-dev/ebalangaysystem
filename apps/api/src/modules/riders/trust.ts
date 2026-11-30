import type { Logger } from 'pino';
import type { Db } from '../../db.js';
import { loadDispatchSettings } from '../dispatch/settings.js';

export const NEUTRAL_TRUST_SCORE = 50;

export interface TrustMetrics {
  /** Offers the rider answered or let expire (withdrawn offers don't count). */
  offers: number;
  accepted: number;
  /** Jobs that ended with the rider: delivered or failed. */
  delivered: number;
  failed: number;
  ratingAverage: number;
  ratingCount: number;
}

/**
 * 40% acceptance + 30% completion + 30% rating, as 0-100. Too few offers in the window keeps
 * the neutral score; no finished jobs counts as full completion, no ratings as a neutral 2.5/5.
 */
export function computeTrustScore(m: TrustMetrics, minOffers: number): number {
  if (m.offers < Math.max(minOffers, 1)) return NEUTRAL_TRUST_SCORE;
  const acceptance = m.accepted / m.offers;
  const finished = m.delivered + m.failed;
  const completion = finished ? m.delivered / finished : 1;
  const rating = m.ratingCount ? m.ratingAverage / 5 : 0.5;
  const score = Math.round(100 * (0.4 * acceptance + 0.3 * completion + 0.3 * rating));
  return Math.min(100, Math.max(0, score));
}

export interface TrustRunResult {
  riders: number;
  updated: number;
}

/** Nightly (03:30 Manila): recomputes every approved rider's Trust Score. */
export async function recomputeTrustScores(
  deps: { db: Db; log?: Logger },
  now = new Date(),
): Promise<TrustRunResult> {
  const { db } = deps;
  const s = await loadDispatchSettings(db);
  const since = new Date(now.getTime() - s.dispatchTrustWindowDays * 86_400_000);

  // Offers live 30 s, so expires_at stands in for the offer time (and hits [status, expires_at]).
  const [offers, jobs, riders] = await Promise.all([
    db.deliveryOffer.groupBy({
      by: ['riderId', 'status'],
      where: { status: { in: ['accepted', 'declined', 'expired'] }, expiresAt: { gte: since } },
      _count: { _all: true },
    }),
    db.delivery.groupBy({
      by: ['riderId', 'status'],
      where: { status: { in: ['delivered', 'failed'] }, createdAt: { gte: since } },
      _count: { _all: true },
    }),
    db.rider.findMany({
      where: { verificationStatus: 'approved' },
      select: { id: true, trustScore: true, ratingAverage: true, ratingCount: true },
    }),
  ]);

  const metrics = new Map<string, TrustMetrics>();
  const of = (id: string, r?: (typeof riders)[number]) => {
    let m = metrics.get(id);
    if (!m) {
      m = { offers: 0, accepted: 0, delivered: 0, failed: 0, ratingAverage: 0, ratingCount: 0 };
      metrics.set(id, m);
    }
    if (r) {
      m.ratingAverage = Number(r.ratingAverage);
      m.ratingCount = r.ratingCount;
    }
    return m;
  };
  for (const o of offers) {
    const m = of(o.riderId);
    m.offers += o._count._all;
    if (o.status === 'accepted') m.accepted += o._count._all;
  }
  for (const j of jobs) {
    if (!j.riderId) continue;
    const m = of(j.riderId);
    if (j.status === 'delivered') m.delivered += j._count._all;
    else m.failed += j._count._all;
  }

  let updated = 0;
  for (const r of riders) {
    const score = computeTrustScore(of(r.id, r), s.dispatchTrustMinOffers);
    if (score === r.trustScore) continue;
    await db.rider.update({
      where: { id: r.id },
      data: { trustScore: score, trustScoreUpdatedAt: now, version: { increment: 1 } },
    });
    updated++;
  }
  await db.rider.updateMany({
    where: { id: { in: riders.map((r) => r.id) } },
    data: { trustScoreUpdatedAt: now },
  });
  deps.log?.info({ riders: riders.length, updated }, 'trust scores recomputed');
  return { riders: riders.length, updated };
}
