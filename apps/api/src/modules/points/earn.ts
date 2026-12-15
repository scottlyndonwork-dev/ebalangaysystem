import type { Db, Tx } from '../../db.js';
import type { OrderRow } from '../orders/service.js';
import { pointsEarned } from '../pricing/engine.js';
import { loadPricingSettings } from '../pricing/settings.js';

/** Best points event running at `at` for the store (its own or platform-wide); 10000 = none. */
export async function pointsMultiplierBps(
  db: Db | Tx,
  merchantId: string,
  at: Date,
): Promise<number> {
  const best = await db.pointsEvent.findFirst({
    where: {
      isActive: true,
      startsAt: { lte: at },
      endsAt: { gt: at },
      OR: [{ merchantId: null }, { merchantId }],
    },
    orderBy: { multiplierBps: 'desc' },
    select: { multiplierBps: true },
  });
  return best?.multiplierBps ?? 10_000;
}

/** What the customer paid for the items themselves, after item discounts and points. */
export const itemsPaidCentavos = (o: OrderRow): bigint =>
  o.subtotalCentavos - (o.discountCentavos - o.deliveryDiscountCentavos) - o.pointsValueCentavos;

/** Points a delivered order earns, from its final items and the event running when it was placed. */
export async function pointsForOrder(tx: Tx, o: OrderRow): Promise<number> {
  if (!o.customerId || o.type === 'pos') return 0;
  return pointsEarned(
    Number(itemsPaidCentavos(o)),
    await loadPricingSettings(tx),
    await pointsMultiplierBps(tx, o.merchantId, o.placedAt ?? o.createdAt),
  );
}

/** Credits `order.pointsEarned`. Runs once per order: only the move to delivered calls it. */
export async function creditOrderPoints(tx: Tx, o: OrderRow, now: Date): Promise<void> {
  const points = o.pointsEarned;
  if (points <= 0 || !o.customerId) return;
  const account = await tx.pointsAccount.upsert({
    where: { userId: o.customerId },
    update: {
      balance: { increment: points },
      lifetimeEarned: { increment: points },
      lastActivityAt: now,
    },
    create: {
      userId: o.customerId,
      balance: points,
      lifetimeEarned: points,
      lastActivityAt: now,
    },
  });
  await tx.pointsTransaction.create({
    data: {
      accountId: account.id,
      type: 'earn',
      points,
      balanceAfter: account.balance,
      orderId: o.id,
      description: `Earned from order ${o.code}`,
      createdAt: now,
    },
  });
}

/** Takes earned points back after a refund; what the customer already spent is let go. */
export async function takeBackPoints(
  tx: Tx,
  o: OrderRow,
  points: number,
  now: Date,
): Promise<void> {
  if (points <= 0 || !o.customerId) return;
  // Locked, so a checkout redeeming at the same time can't push the balance below zero.
  const [account] = await tx.$queryRaw<{ id: string; balance: number }[]>`
    SELECT id, balance FROM points_accounts WHERE user_id = ${o.customerId}::uuid FOR UPDATE`;
  const taken = Math.min(points, account?.balance ?? 0);
  if (!account || taken <= 0) return;
  await tx.pointsAccount.update({
    where: { id: account.id },
    data: { balance: { decrement: taken }, lifetimeEarned: { decrement: taken } },
  });
  await tx.pointsTransaction.create({
    data: {
      accountId: account.id,
      type: 'adjustment',
      points: -taken,
      balanceAfter: account.balance - taken,
      orderId: o.id,
      description: `Refund of order ${o.code}`,
      createdAt: now,
    },
  });
}
