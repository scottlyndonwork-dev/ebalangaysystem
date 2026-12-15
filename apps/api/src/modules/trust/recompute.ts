/** Nightly (03:30 Manila): Trust Scores of customers, stores and riders. */
import type { Logger } from 'pino';
import type { Db } from '../../db.js';
import { loadDispatchSettings } from '../dispatch/settings.js';
import {
  type CustomerMetrics,
  customerTrustScore,
  type MerchantMetrics,
  merchantTrustScore,
  type RiderMetrics,
  riderTrustScore,
} from './score.js';
import { CUSTOMER_FAULT, loadTrustSettings, RIDER_FAULT } from './settings.js';

export interface TrustRunResult {
  scored: number;
  updated: number;
}
type Deps = { db: Db; log?: Logger };
type Scored = { id: string; trust_score: number };

const BATCH = 500;
const NIL = '00000000-0000-0000-0000-000000000000';
const daysAgo = (now: Date, days: number) => new Date(now.getTime() - days * 86_400_000);

/** Walks `load` page by page (by id) and saves the scores that changed. */
async function run<R extends Scored>(
  load: (after: string) => Promise<R[]>,
  score: (row: R) => number,
  save: (changed: { id: string; score: number }[], scored: string[]) => Promise<unknown>,
): Promise<TrustRunResult> {
  const out: TrustRunResult = { scored: 0, updated: 0 };
  let after = NIL;
  for (;;) {
    const rows = await load(after);
    if (rows.length) {
      const changed = rows
        .map((r) => ({ id: r.id, score: score(r), before: r.trust_score }))
        .filter((r) => r.score !== r.before);
      await save(
        changed,
        rows.map((r) => r.id),
      );
      out.scored += rows.length;
      out.updated += changed.length;
    }
    if (rows.length < BATCH) return out;
    after = rows.at(-1)?.id ?? after;
  }
}

/** Customers who ordered within the window, or whose score must fall back to neutral. */
async function recomputeCustomers(db: Db, now: Date): Promise<TrustRunResult> {
  const s = await loadTrustSettings(db);
  const since = daysAgo(now, s.customerTrustWindowDays);
  const opts = { minOrders: s.customerTrustMinOrders, tenureDays: s.trustTenureDays };
  return run<Scored & CustomerMetrics>(
    (after) => db.$queryRaw`
      SELECT u.id, u.trust_score, o.delivered, o.cancelled, o.failed, o.refunded,
        (EXTRACT(EPOCH FROM ${now}::timestamptz - u.created_at) / 86400)::float8 AS "accountDays"
      FROM users u
      CROSS JOIN LATERAL (
        SELECT count(*)::int AS orders,
          (count(*) FILTER (WHERE status = 'delivered'))::int AS delivered,
          (count(*) FILTER (WHERE status = 'cancelled' AND cancelled_by = 'customer'))::int
            AS cancelled,
          (count(*) FILTER (WHERE status = 'failed' AND failure_pay = 'paid'
            AND failure_reason = ANY(${CUSTOMER_FAULT})))::int AS failed,
          (count(*) FILTER (WHERE status = 'delivered' AND EXISTS (
            SELECT 1 FROM refunds r WHERE r.order_id = orders.id AND r.status = 'succeeded'
          )))::int AS refunded
        FROM orders
        WHERE customer_id = u.id AND type <> 'pos' AND created_at >= ${since}::timestamptz
      ) o
      WHERE u.id > ${after}::uuid AND (o.orders > 0 OR u.trust_score <> 50)
      ORDER BY u.id LIMIT ${BATCH}`,
    (m) => customerTrustScore(m, opts),
    (changed, scored) =>
      db.$transaction([
        ...changed.map((c) =>
          db.user.update({ where: { id: c.id }, data: { trustScore: c.score } }),
        ),
        db.user.updateMany({
          where: { id: { in: scored } },
          data: { trustScoreUpdatedAt: now },
        }),
      ]),
  );
}

async function recomputeMerchants(db: Db, now: Date): Promise<TrustRunResult> {
  const s = await loadTrustSettings(db);
  const since = daysAgo(now, s.merchantTrustWindowDays);
  const opts = { minOrders: s.merchantTrustMinOrders, tenureDays: s.trustTenureDays };
  return run<Scored & MerchantMetrics>(
    (after) => db.$queryRaw`
      SELECT m.id, m.trust_score, o.delivered, o.cancelled, o.missed, o.refunded,
        m.rating_average::float8 AS "ratingAverage", m.rating_count AS "ratingCount",
        (EXTRACT(EPOCH FROM ${now}::timestamptz - m.created_at) / 86400)::float8 AS "accountDays"
      FROM merchants m
      CROSS JOIN LATERAL (
        SELECT (count(*) FILTER (WHERE status = 'delivered'))::int AS delivered,
          (count(*) FILTER (WHERE status = 'cancelled' AND cancelled_by = 'merchant'))::int
            AS cancelled,
          (count(*) FILTER (WHERE status = 'cancelled' AND cancelled_by = 'system'
            AND confirmed_at IS NULL))::int AS missed,
          (count(*) FILTER (WHERE status = 'delivered' AND EXISTS (
            SELECT 1 FROM refunds r WHERE r.order_id = orders.id AND r.status = 'succeeded'
              AND r.funded_by = 'merchant'
          )))::int AS refunded
        FROM orders
        WHERE merchant_id = m.id AND type <> 'pos' AND placed_at >= ${since}::timestamptz
      ) o
      WHERE m.id > ${after}::uuid AND m.status = 'active'
      ORDER BY m.id LIMIT ${BATCH}`,
    (m) => merchantTrustScore(m, opts),
    (changed, scored) =>
      db.$transaction([
        ...changed.map((c) =>
          db.merchant.update({ where: { id: c.id }, data: { trustScore: c.score } }),
        ),
        db.merchant.updateMany({
          where: { id: { in: scored } },
          data: { trustScoreUpdatedAt: now },
        }),
      ]),
  );
}

async function recomputeRiders(db: Db, now: Date): Promise<TrustRunResult> {
  const d = await loadDispatchSettings(db);
  const s = await loadTrustSettings(db);
  const since = daysAgo(now, d.dispatchTrustWindowDays);
  const opts = { minOffers: d.dispatchTrustMinOffers, tenureDays: s.trustTenureDays };
  // Offers live 30 s, so expires_at stands in for the offer time.
  return run<Scored & RiderMetrics>(
    (after) => db.$queryRaw`
      SELECT r.id, r.trust_score, f.offers, f.accepted, o.delivered, o.failed, o.refunded,
        r.rating_average::float8 AS "ratingAverage", r.rating_count AS "ratingCount",
        (EXTRACT(EPOCH FROM ${now}::timestamptz - r.created_at) / 86400)::float8 AS "accountDays"
      FROM riders r
      CROSS JOIN LATERAL (
        SELECT count(*)::int AS offers,
          (count(*) FILTER (WHERE status = 'accepted'))::int AS accepted
        FROM delivery_offers
        WHERE rider_id = r.id AND status IN ('accepted', 'declined', 'expired')
          AND expires_at >= ${since}::timestamptz
      ) f
      CROSS JOIN LATERAL (
        SELECT (count(*) FILTER (WHERE status = 'delivered'))::int AS delivered,
          (count(*) FILTER (WHERE status = 'failed'
            AND failure_reason = ANY(${RIDER_FAULT})))::int AS failed,
          (count(*) FILTER (WHERE status = 'delivered' AND EXISTS (
            SELECT 1 FROM refunds x WHERE x.order_id = orders.id AND x.status = 'succeeded'
              AND x.funded_by = 'rider'
          )))::int AS refunded
        FROM orders
        WHERE rider_id = r.id AND status IN ('delivered', 'failed')
          AND created_at >= ${since}::timestamptz
      ) o
      WHERE r.id > ${after}::uuid AND r.verification_status = 'approved'
      ORDER BY r.id LIMIT ${BATCH}`,
    (m) => riderTrustScore(m, opts),
    (changed, scored) =>
      db.$transaction([
        ...changed.map((c) =>
          db.rider.update({
            where: { id: c.id },
            data: { trustScore: c.score, version: { increment: 1 } },
          }),
        ),
        db.rider.updateMany({
          where: { id: { in: scored } },
          data: { trustScoreUpdatedAt: now },
        }),
      ]),
  );
}

export async function recomputeTrustScores(deps: Deps, now = new Date()) {
  const result = {
    customers: await recomputeCustomers(deps.db, now),
    merchants: await recomputeMerchants(deps.db, now),
    riders: await recomputeRiders(deps.db, now),
  };
  deps.log?.info(result, 'trust scores recomputed');
  return result;
}
