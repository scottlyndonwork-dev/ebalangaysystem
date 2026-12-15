import type { Db } from '../../db.js';
import { loadFinanceSettings } from '../ledger/settings.js';

export const POINTS_EXPIRY_BATCH_SIZE = 500;

export interface PointsExpiryResult {
  accounts: number;
  points: number;
}

/**
 * Expires the whole balance of accounts that neither earned nor redeemed for the inactivity
 * window (`points_inactivity_months`). Reruns are no-ops: the balance is already zero.
 */
export async function expirePoints(db: Db, now = new Date()): Promise<PointsExpiryResult> {
  const { pointsInactivityMonths: months } = await loadFinanceSettings(db);
  const result: PointsExpiryResult = { accounts: 0, points: 0 };
  let after = '00000000-0000-0000-0000-000000000000';
  for (;;) {
    const candidates = await db.$queryRaw<{ id: string }[]>`
      SELECT id FROM points_accounts
      WHERE id > ${after}::uuid AND balance > 0
        AND last_activity_at <= ${now}::timestamptz - make_interval(months => ${months}::int)
      ORDER BY id
      LIMIT ${POINTS_EXPIRY_BATCH_SIZE}`;
    for (const { id } of candidates) {
      const expired = await db.$transaction(async (tx) => {
        // Re-checked under the row lock: an order may have earned or redeemed meanwhile.
        const [row] = await tx.$queryRaw<{ balance: number }[]>`
          SELECT balance FROM points_accounts
          WHERE id = ${id}::uuid AND balance > 0
            AND last_activity_at <= ${now}::timestamptz - make_interval(months => ${months}::int)
          FOR UPDATE`;
        if (!row) return 0;
        await tx.pointsAccount.update({ where: { id }, data: { balance: 0 } });
        await tx.pointsTransaction.create({
          data: {
            accountId: id,
            type: 'expire',
            points: -row.balance,
            balanceAfter: 0,
            description: `No activity for ${months} months`,
            createdAt: now,
          },
        });
        return row.balance;
      });
      if (expired > 0) {
        result.accounts++;
        result.points += expired;
      }
    }
    if (candidates.length < POINTS_EXPIRY_BATCH_SIZE) break;
    after = candidates.at(-1)?.id ?? after;
  }
  return result;
}
