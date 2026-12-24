import { SocketEvent } from '@ebalangay/shared';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Tx } from '../../db.js';
import { writeEvent } from '../../lib/outbox.js';
import type { OutboxPush } from '../notifications/payload.js';

/** Recipients per outbox row, so one push job stays small. */
export const FOLLOWER_PUSH_CHUNK = 500;

/** Followers of the store, minus customers it blocked. */
export const reachableFollowers = (merchantId: string): Prisma.FollowerWhereInput => ({
  merchantId,
  user: { merchantBlocks: { none: { merchantId } } },
});

/**
 * One promo push to every reachable follower, written to the outbox inside the caller's
 * transaction. Customers who turned promo messages off are skipped at delivery.
 */
export async function pushToFollowers(
  tx: Tx,
  merchantId: string,
  source: { aggregateType: string; aggregateId: string },
  push: Pick<OutboxPush, 'titleKey' | 'bodyKey' | 'params'>,
): Promise<number> {
  let after: string | undefined;
  let total = 0;
  for (;;) {
    const rows = await tx.follower.findMany({
      where: { ...reachableFollowers(merchantId), ...(after ? { userId: { gt: after } } : {}) },
      select: { userId: true },
      orderBy: { userId: 'asc' },
      take: FOLLOWER_PUSH_CHUNK,
    });
    if (rows.length) {
      total += rows.length;
      await writeEvent(tx, {
        event: SocketEvent.NOTIFICATION_CREATED,
        ...source,
        version: 0,
        data: {},
        rooms: [],
        push: {
          ...push,
          userIds: rows.map((r) => r.userId),
          category: 'promo',
          app: 'customer',
          dedupeKey: `${source.aggregateType}:${source.aggregateId}`,
        },
      });
    }
    after = rows.at(-1)?.userId;
    if (rows.length < FOLLOWER_PUSH_CHUNK) return total;
  }
}
