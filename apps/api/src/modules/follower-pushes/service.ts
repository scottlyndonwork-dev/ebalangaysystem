import {
  addManilaDays,
  type CreateFollowerPushInput,
  type FollowerPush,
  type FollowerPushPageQuery,
  type FollowerPushQuota,
  startOfManilaDay,
} from '@ebalangay/shared';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { type Db, type Tx, withMerchantContext } from '../../db.js';
import type { FollowerPush as FollowerPushRow } from '../../generated/prisma/client.js';
import { writeAudit } from '../../lib/audit.js';
import { AppError } from '../../lib/errors.js';
import { loadSettings } from '../../lib/settings.js';
import { pushToFollowers, reachableFollowers } from './notify.js';

/** platform_settings, snake_case keys. */
const followerPushSettingsSchema = z.object({
  followerPushPerDay: z.number().int().min(0).max(10),
});
export const DEFAULT_FOLLOWER_PUSH_SETTINGS: z.infer<typeof followerPushSettingsSchema> = {
  followerPushPerDay: 1,
};

const toFollowerPush = (p: FollowerPushRow): FollowerPush => ({
  id: p.id,
  title: p.title,
  body: p.body,
  recipientCount: p.recipientCount,
  createdAt: p.createdAt.toISOString(),
});

async function quotaOf(tx: Tx, merchantId: string, perDay: number): Promise<FollowerPushQuota> {
  const now = new Date();
  const dayStart = startOfManilaDay(now);
  const [followerCount, sentToday] = await Promise.all([
    tx.follower.count({ where: reachableFollowers(merchantId) }),
    tx.followerPush.count({ where: { merchantId, createdAt: { gte: dayStart } } }),
  ]);
  return {
    followerCount,
    perDay,
    sentToday,
    nextAt: sentToday >= perDay ? addManilaDays(dayStart, 1).toISOString() : null,
  };
}

const perDayOf = async (db: Db) =>
  (await loadSettings(db, followerPushSettingsSchema, DEFAULT_FOLLOWER_PUSH_SETTINGS))
    .followerPushPerDay;

export async function followerPushQuota(db: Db, merchantId: string): Promise<FollowerPushQuota> {
  const perDay = await perDayOf(db);
  return withMerchantContext(db, merchantId, (tx) => quotaOf(tx, merchantId, perDay));
}

/** Newest first. */
export async function listFollowerPushes(db: Db, merchantId: string, q: FollowerPushPageQuery) {
  const rows = await withMerchantContext(db, merchantId, (tx) =>
    tx.followerPush.findMany({
      where: { merchantId, ...(q.cursor ? { id: { lt: q.cursor } } : {}) },
      orderBy: { id: 'desc' },
      take: q.limit + 1,
    }),
  );
  const page = rows.slice(0, q.limit);
  return {
    items: page.map(toFollowerPush),
    nextCursor: rows.length > q.limit ? (page.at(-1)?.id ?? null) : null,
  };
}

export async function sendFollowerPush(
  db: Db,
  req: FastifyRequest,
  merchantId: string,
  input: CreateFollowerPushInput,
): Promise<FollowerPush> {
  const perDay = await perDayOf(db);
  return withMerchantContext(db, merchantId, async (tx) => {
    // One at a time per store, or two sends at once could both pass the daily limit.
    await tx.$queryRaw`SELECT id FROM merchants WHERE id = ${merchantId}::uuid FOR NO KEY UPDATE`;
    const store = await tx.merchant.findUniqueOrThrow({
      where: { id: merchantId },
      select: { name: true, status: true },
    });
    if (store.status !== 'active') {
      throw new AppError('CONFLICT', 'Your store must be active to message followers');
    }
    const quota = await quotaOf(tx, merchantId, perDay);
    if (quota.nextAt) {
      throw new AppError('RATE_LIMITED', 'You have used today’s messages to followers', {
        nextAt: quota.nextAt,
      });
    }
    if (!quota.followerCount) {
      throw new AppError('CONFLICT', 'Your store has no followers yet');
    }
    const row = await tx.followerPush.create({
      data: {
        merchantId,
        title: input.title,
        body: input.body,
        recipientCount: 0,
        createdById: req.auth?.userId ?? null,
      },
    });
    const recipientCount = await pushToFollowers(
      tx,
      merchantId,
      { aggregateType: 'follower_push', aggregateId: row.id },
      {
        titleKey: 'notifications:followerMessage.title',
        bodyKey: 'notifications:followerMessage.body',
        params: { store: store.name, title: input.title, body: input.body },
      },
    );
    const saved = await tx.followerPush.update({
      where: { id: row.id },
      data: { recipientCount },
    });
    await writeAudit(tx, req, {
      action: 'follower_push.send',
      targetType: 'follower_push',
      targetId: row.id,
      merchantId,
    });
    return toFollowerPush(saved);
  });
}
