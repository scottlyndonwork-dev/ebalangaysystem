/**
 * Cash on delivery by trust: the Trust Score sets the largest cash amount of one order, and
 * repeated failed deliveries that were the customer's fault block cash until an admin lifts it.
 */
import { type CodTerms, SocketEvent } from '@ebalangay/shared';
import type { Db, Tx } from '../../db.js';
import { writeAudit } from '../../lib/audit.js';
import { AppError } from '../../lib/errors.js';
import { writeEvent } from '../../lib/outbox.js';
import { effectiveTrustScore } from '../dispatch/ranking.js';
import type { OrderRow } from '../orders/service.js';
import { CUSTOMER_FAULT, loadTrustSettings, type TrustSettings } from './settings.js';

export function codLimitFor(score: number, s: TrustSettings): number {
  if (score >= s.customerTrustHighMin) return s.codLimitHighCentavos;
  return score >= s.customerTrustNormalMin ? s.codLimitNormalCentavos : s.codLimitLowCentavos;
}

/** May this customer pay `cashDueCentavos` in cash? Nothing due (paid by wallet) always may. */
export async function codTerms(
  db: Db | Tx,
  userId: string,
  cashDueCentavos: number,
): Promise<CodTerms> {
  const u = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { trustScore: true, trustScoreOverride: true, codBlockedAt: true },
  });
  const s = await loadTrustSettings(db);
  const score = effectiveTrustScore(u.trustScore, u.trustScoreOverride);
  const limitCentavos = u.codBlockedAt ? 0 : codLimitFor(score, s);
  const available = cashDueCentavos <= limitCentavos;
  return {
    available,
    limitCentavos,
    reason: available ? null : u.codBlockedAt ? 'blocked' : 'over_limit',
  };
}

export function assertCodAllowed(terms: CodTerms): void {
  if (terms.available) return;
  throw new AppError(
    'COD_UNAVAILABLE',
    terms.reason === 'blocked'
      ? 'Cash on delivery is paused for your account'
      : 'This order is above your cash on delivery limit',
    terms,
  );
}

/** Failed deliveries that count toward a block: proven ones, since the last time it was lifted. */
export function countCustomerFailures(
  db: Db | Tx,
  userId: string,
  liftedAt: Date | null,
  s: TrustSettings,
  now: Date,
): Promise<number> {
  const since = new Date(now.getTime() - s.codBlockWindowDays * 86_400_000);
  return db.order.count({
    where: {
      customerId: userId,
      status: 'failed',
      // Paid = the rider had photo proof or an admin agreed.
      failurePay: 'paid',
      failureReason: { in: CUSTOMER_FAULT },
      failedAt: { gt: liftedAt && liftedAt > since ? liftedAt : since },
    },
  });
}

async function notify(tx: Tx, userId: string, key: 'codBlocked' | 'codUnblocked', now: Date) {
  await writeEvent(tx, {
    event: SocketEvent.NOTIFICATION_CREATED,
    aggregateType: 'user',
    aggregateId: userId,
    version: 0,
    data: {},
    rooms: [],
    push: {
      userIds: [userId],
      titleKey: `notifications:${key}.title`,
      bodyKey: `notifications:${key}.body`,
      category: 'system',
      app: 'customer',
      dedupeKey: `user:${userId}:${key}:${now.getTime()}`,
    },
    occurredAt: now,
  });
}

/** Call after a failed delivery is settled; blocks cash when this was one too many. */
export async function blockCodAfterFailure(tx: Tx, o: OrderRow, now: Date): Promise<void> {
  const counts = CUSTOMER_FAULT.some((r) => r === o.failureReason);
  if (!o.customerId || o.failurePay !== 'paid' || !counts) return;
  // Two orders failing at the same moment must see each other.
  await tx.$queryRaw`SELECT id FROM users WHERE id = ${o.customerId}::uuid FOR NO KEY UPDATE`;
  const u = await tx.user.findUniqueOrThrow({
    where: { id: o.customerId },
    select: { codBlockedAt: true, codBlockLiftedAt: true },
  });
  if (u.codBlockedAt) return;
  const s = await loadTrustSettings(tx);
  const failures = await countCustomerFailures(tx, o.customerId, u.codBlockLiftedAt, s, now);
  if (failures < s.codBlockFailures) return;
  await tx.user.update({ where: { id: o.customerId }, data: { codBlockedAt: now } });
  await writeAudit(tx, null, {
    action: 'customer.cod.block',
    actorRole: 'system',
    targetType: 'user',
    targetId: o.customerId,
    metadata: { failures, orderId: o.id },
  });
  await notify(tx, o.customerId, 'codBlocked', now);
}

/** Admin: block or lift by hand; false if nothing changed. Lifting clears the failures so far. */
export async function setCodBlock(
  tx: Tx,
  userId: string,
  blocked: boolean,
  now = new Date(),
): Promise<boolean> {
  const { count } = await tx.user.updateMany({
    where: { id: userId, codBlockedAt: blocked ? null : { not: null } },
    data: blocked ? { codBlockedAt: now } : { codBlockedAt: null, codBlockLiftedAt: now },
  });
  if (count === 0) return false;
  await notify(tx, userId, blocked ? 'codBlocked' : 'codUnblocked', now);
  return true;
}
