import { type BadgeProgress, Rooms, SocketEvent } from '@ebalangay/shared';
import type { Logger } from 'pino';
import { z } from 'zod';
import type { Db, Tx } from '../../db.js';
import { Prisma } from '../../generated/prisma/client.js';
import { writeAudit } from '../../lib/audit.js';
import { writeEvent } from '../../lib/outbox.js';
import { loadSettings } from '../../lib/settings.js';
import { merchantStaffUserIds } from '../orders/transitions.js';

/** Verified badge rules (platform_settings rows, snake_case keys). */
export const badgeSettingsSchema = z.object({
  badgeWindowDays: z.number().int().min(7).max(365),
  badgeMinDelivered: z.number().int().min(1),
  /** Min share of orders the store saw through, in basis points. */
  badgeMinCompletionBps: z.number().int().min(0).max(10_000),
  /** Minimum average rating x100 (450 = 4.50). */
  badgeMinRatingX100: z.number().int().min(100).max(500),
  badgeMinReviews: z.number().int().min(0),
  /** Days (Manila) with an accepted order, within the last `badgeActiveWindowDays`. */
  badgeMinActiveDays: z.number().int().min(0).max(365),
  badgeActiveWindowDays: z.number().int().min(1).max(365),
});
export type BadgeSettings = z.infer<typeof badgeSettingsSchema>;

export const DEFAULT_BADGE_SETTINGS: BadgeSettings = {
  badgeWindowDays: 90,
  badgeMinDelivered: 30,
  badgeMinCompletionBps: 9_500,
  badgeMinRatingX100: 450,
  badgeMinReviews: 10,
  badgeMinActiveDays: 20,
  badgeActiveWindowDays: 30,
};

export const BADGE_BATCH_SIZE = 200;

export interface BadgeMetrics {
  status: string;
  delivered: number;
  /** Cancelled by the store, or cancelled by the system because nobody accepted them. */
  notCompleted: number;
  activeDays: number;
  reviews: number;
  /** Null without reviews. */
  rating: number | null;
}

export type BadgeCheck =
  'active' | 'min_delivered' | 'min_completion' | 'min_rating' | 'min_reviews' | 'min_active_days';

/** Checks the merchant fails; empty = qualifies. */
export function failedBadgeChecks(m: BadgeMetrics, s: BadgeSettings): BadgeCheck[] {
  const failed: BadgeCheck[] = [];
  if (m.status !== 'active') failed.push('active');
  if (m.delivered < s.badgeMinDelivered) failed.push('min_delivered');
  // Integer compare: delivered / finished >= bps / 10000.
  if (m.delivered * 10_000 < s.badgeMinCompletionBps * (m.delivered + m.notCompleted))
    failed.push('min_completion');
  if (m.activeDays < s.badgeMinActiveDays) failed.push('min_active_days');
  if (m.reviews < s.badgeMinReviews) failed.push('min_reviews');
  if (m.rating === null || Math.round(m.rating * 100) < s.badgeMinRatingX100)
    failed.push('min_rating');
  return failed;
}

export interface BadgeResult {
  evaluated: number;
  granted: number;
  revoked: number;
}

interface Row {
  id: string;
  name: string;
  status: string;
  verified_badge: boolean;
  delivered: number;
  not_completed: number;
  active_days: number;
  reviews: number;
  rating: number | null;
}

/** Order and review numbers behind the badge rules, for the stores matching `where` (alias m). */
function metricRows(db: Db | Tx, s: BadgeSettings, now: Date, where: Prisma.Sql) {
  const since = new Date(now.getTime() - s.badgeWindowDays * 86_400_000);
  const activeSince = new Date(now.getTime() - s.badgeActiveWindowDays * 86_400_000);
  return db.$queryRaw<Row[]>`
      SELECT m.id, m.name, m.status::text AS status, m.verified_badge,
        COALESCE(o.delivered, 0)::int AS delivered,
        COALESCE(o.not_completed, 0)::int AS not_completed,
        COALESCE(d.active_days, 0)::int AS active_days,
        COALESCE(r.reviews, 0)::int AS reviews,
        r.rating::float8 AS rating
      FROM merchants m
      LEFT JOIN LATERAL (
        SELECT count(*) FILTER (WHERE status = 'delivered') AS delivered,
          count(*) FILTER (WHERE status = 'cancelled' AND (cancelled_by = 'merchant'
            OR (cancelled_by = 'system' AND confirmed_at IS NULL))) AS not_completed
        FROM orders
        WHERE merchant_id = m.id AND type <> 'pos' AND placed_at >= ${since}::timestamptz
      ) o ON true
      LEFT JOIN LATERAL (
        SELECT count(DISTINCT (placed_at AT TIME ZONE 'Asia/Manila')::date) AS active_days
        FROM orders
        WHERE merchant_id = m.id AND type <> 'pos' AND placed_at >= ${activeSince}::timestamptz
          AND confirmed_at IS NOT NULL
      ) d ON true
      LEFT JOIN LATERAL (
        SELECT count(*) AS reviews, avg(rating) AS rating
        FROM reviews
        WHERE merchant_id = m.id AND target = 'merchant' AND NOT is_hidden
          AND created_at >= ${since}::timestamptz
      ) r ON true
      WHERE ${where}
      ORDER BY m.id
      LIMIT ${BADGE_BATCH_SIZE}`;
}

const metricsOf = (row: Row): BadgeMetrics => ({
  status: row.status,
  delivered: row.delivered,
  notCompleted: row.not_completed,
  activeDays: row.active_days,
  reviews: row.reviews,
  rating: row.rating,
});

/** Live numbers for one store; the badge itself changes only in the weekly run. */
export async function badgeProgress(
  db: Db | Tx,
  merchantId: string,
  now = new Date(),
): Promise<BadgeProgress | null> {
  const s = await loadSettings(db, badgeSettingsSchema, DEFAULT_BADGE_SETTINGS);
  const [row] = await metricRows(db, s, now, Prisma.sql`m.id = ${merchantId}::uuid`);
  if (!row) return null;
  const m = metricsOf(row);
  const failed = failedBadgeChecks(m, s);
  const finished = m.delivered + m.notCompleted;
  const rating = m.rating === null ? null : Math.round(m.rating * 100);
  // Rounded down: never show the target as reached when it isn't.
  const completion = finished ? Math.floor((m.delivered * 10_000) / finished) : null;
  return {
    verifiedBadge: row.verified_badge,
    windowDays: s.badgeWindowDays,
    activeWindowDays: s.badgeActiveWindowDays,
    rules: [
      {
        rule: 'rating',
        value: rating,
        target: s.badgeMinRatingX100,
        met: !failed.includes('min_rating'),
      },
      {
        rule: 'reviews',
        value: m.reviews,
        target: s.badgeMinReviews,
        met: !failed.includes('min_reviews'),
      },
      {
        rule: 'completion',
        value: completion,
        target: s.badgeMinCompletionBps,
        // The weekly check lets a store without orders pass this rule; a progress list shouldn't.
        met: finished > 0 && !failed.includes('min_completion'),
      },
      {
        rule: 'delivered',
        value: m.delivered,
        target: s.badgeMinDelivered,
        met: !failed.includes('min_delivered'),
      },
      {
        rule: 'active_days',
        value: m.activeDays,
        target: s.badgeMinActiveDays,
        met: !failed.includes('min_active_days'),
      },
    ],
  };
}

/**
 * Weekly (Mon 03:00 PHT): grants the Verified badge to active merchants meeting every rule over
 * the window and revokes it from those that no longer do. Every change is audit-logged and the
 * merchant's staff are notified. POS sales don't count toward the order rules.
 */
export async function evaluateVerifiedBadges(
  deps: { db: Db; log?: Logger },
  now = new Date(),
): Promise<BadgeResult> {
  const { db } = deps;
  const s = await loadSettings(db, badgeSettingsSchema, DEFAULT_BADGE_SETTINGS);
  const result: BadgeResult = { evaluated: 0, granted: 0, revoked: 0 };
  let after = '00000000-0000-0000-0000-000000000000';
  for (;;) {
    const rows = await metricRows(
      db,
      s,
      now,
      Prisma.sql`m.id > ${after}::uuid AND (m.status = 'active' OR m.verified_badge)`,
    );

    for (const row of rows) {
      result.evaluated++;
      const metrics = metricsOf(row);
      const failed = failedBadgeChecks(metrics, s);
      const qualifies = failed.length === 0;
      if (qualifies === row.verified_badge) continue;
      const changed = await db.$transaction((tx) => setBadge(tx, row, qualifies, failed, metrics));
      if (!changed) continue;
      if (qualifies) result.granted++;
      else result.revoked++;
    }
    if (rows.length < BADGE_BATCH_SIZE) break;
    after = rows.at(-1)?.id ?? after;
  }
  if (result.granted || result.revoked) deps.log?.info(result, 'verified badges updated');
  return result;
}

async function setBadge(
  tx: Tx,
  row: Row,
  verifiedBadge: boolean,
  failed: BadgeCheck[],
  metrics: BadgeMetrics,
): Promise<boolean> {
  // Guarded: an admin may have changed it since the read.
  const { count } = await tx.merchant.updateMany({
    where: { id: row.id, verifiedBadge: !verifiedBadge },
    data: { verifiedBadge, version: { increment: 1 } },
  });
  if (count === 0) return false;
  const { version } = await tx.merchant.findUniqueOrThrow({
    where: { id: row.id },
    select: { version: true },
  });
  const action = verifiedBadge ? 'merchant.verified_badge.grant' : 'merchant.verified_badge.revoke';
  await writeAudit(tx, null, {
    action,
    actorRole: 'system',
    targetType: 'merchant',
    targetId: row.id,
    merchantId: row.id,
    metadata: { failed, ...metrics },
  });
  const key = verifiedBadge ? 'verifiedBadgeGranted' : 'verifiedBadgeRevoked';
  await writeEvent(tx, {
    event: SocketEvent.MERCHANT_BADGE_UPDATED,
    aggregateType: 'merchant',
    aggregateId: row.id,
    version,
    data: { merchantId: row.id, verifiedBadge, failed },
    rooms: [Rooms.merchant(row.id)],
    push: {
      userIds: await merchantStaffUserIds(tx, row.id),
      titleKey: `notifications:${key}.title`,
      bodyKey: `notifications:${key}.body`,
      params: { store: row.name },
      category: 'system',
      app: 'merchant',
      dedupeKey: `merchant:${row.id}:badge:${version}`,
    },
  });
  return true;
}
