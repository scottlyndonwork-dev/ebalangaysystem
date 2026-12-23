/**
 * Ratings of a delivered order: one for the store and one for the rider. The averages shown on
 * stores and riders are recomputed under a lock on that store or rider whenever one changes.
 */
import {
  addManilaDays,
  manilaDateKey,
  type OrderReview,
  type RatingSummary,
  type Review,
  type ReviewFlagReason,
  type RiderReview,
  SocketEvent,
  startOfManilaDay,
  toManilaParts,
} from '@ebalangay/shared';
import type { z } from 'zod';
import type { createReviewInputSchema } from '@ebalangay/shared';
import { type Db, type Tx, withMerchantContext } from '../../db.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import { writeEvent } from '../../lib/outbox.js';
import type { Storage } from '../../lib/storage.js';
import { assertOwnUploads } from '../../lib/upload.js';
import { isUniqueViolation } from '../orders/place.js';
import { merchantStaffUserIds } from '../orders/transitions.js';

export const REVIEW_WINDOW_DAYS = 30;

export const reviewPhotoPrefix = (userId: string) => `reviews/${userId}`;

export const reviewInclude = {
  author: { select: { firstName: true, lastName: true } },
  order: { select: { code: true } },
  reply: { select: { body: true, createdAt: true } },
} satisfies Prisma.ReviewInclude;
export type ReviewRow = Prisma.ReviewGetPayload<{ include: typeof reviewInclude }>;

const publicName = (u: { firstName: string; lastName: string }) => {
  const initial = [...u.lastName.trim()][0];
  return [u.firstName.trim() || 'Customer', initial ? `${initial}.` : ''].join(' ').trim();
};

export const toReview = (r: ReviewRow): Review => ({
  id: r.id,
  authorName: publicName(r.author),
  target: r.target,
  targetId: (r.target === 'merchant' ? r.merchantId : r.riderId) ?? '',
  rating: r.rating,
  comment: r.comment,
  photoUrls: r.photoUrls,
  merchantReply: r.reply?.body ?? null,
  merchantRepliedAt: r.reply?.createdAt.toISOString() ?? null,
  createdAt: r.createdAt.toISOString(),
});

export const toOrderReview = (r: ReviewRow): OrderReview => ({
  ...toReview(r),
  orderId: r.orderId,
  orderCode: r.order.code,
  isHidden: r.isHidden,
});

export const toRiderReview = (r: ReviewRow): RiderReview => ({
  id: r.id,
  rating: r.rating,
  comment: r.comment,
  createdAt: r.createdAt.toISOString(),
});

/** Recounts the target's average from its visible reviews. Call last in the transaction. */
export async function refreshRating(
  tx: Tx,
  r: Pick<ReviewRow, 'target' | 'merchantId' | 'riderId'>,
): Promise<void> {
  // The lock comes first, as its own statement, so the recount sees every review committed
  // before it. NO KEY: plain FOR UPDATE would deadlock with the inserts' foreign key locks.
  if (r.target === 'merchant' && r.merchantId) {
    await tx.$queryRaw`SELECT id FROM merchants WHERE id = ${r.merchantId}::uuid FOR NO KEY UPDATE`;
    await tx.$executeRaw`
      UPDATE merchants SET rating_average = s.average, rating_count = s.count
      FROM (SELECT COALESCE(avg(rating), 0)::numeric(3, 2) AS average, count(*)::int AS count
            FROM reviews
            WHERE merchant_id = ${r.merchantId}::uuid AND target = 'merchant' AND NOT is_hidden) s
      WHERE id = ${r.merchantId}::uuid`;
  } else if (r.target === 'rider' && r.riderId) {
    await tx.$queryRaw`SELECT id FROM riders WHERE id = ${r.riderId}::uuid FOR NO KEY UPDATE`;
    await tx.$executeRaw`
      UPDATE riders SET rating_average = s.average, rating_count = s.count
      FROM (SELECT COALESCE(avg(rating), 0)::numeric(3, 2) AS average, count(*)::int AS count
            FROM reviews
            WHERE rider_id = ${r.riderId}::uuid AND target = 'rider' AND NOT is_hidden) s
      WHERE id = ${r.riderId}::uuid`;
  }
}

export async function ratingSummary(db: Db, merchantId: string): Promise<RatingSummary> {
  const [m, groups] = await Promise.all([
    db.merchant.findUnique({
      where: { id: merchantId },
      select: { status: true, ratingAverage: true, ratingCount: true },
    }),
    db.review.groupBy({
      by: ['rating'],
      where: { merchantId, target: 'merchant', isHidden: false },
      _count: { _all: true },
    }),
  ]);
  if (m?.status !== 'active') throw new AppError('NOT_FOUND', 'Store not found');
  const stars = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const g of groups) stars[g.rating as keyof typeof stars] = g._count._all;
  return { average: Number(m.ratingAverage), count: m.ratingCount, stars };
}

const WEEK_MS = 7 * 86_400_000;

/**
 * Store reviews per week for the last `weeks` weeks, this one included. Weeks start Monday in
 * Manila; weeks without reviews are listed with average null.
 */
export async function ratingTrend(
  db: Db,
  merchantId: string,
  weeks: number,
  now = new Date(),
): Promise<{ weekStart: string; count: number; average: number | null }[]> {
  const today = startOfManilaDay(now);
  // 0 = Monday ... 6 = Sunday
  const sinceMonday = (toManilaParts(now).dayOfWeek + 6) % 7;
  const thisWeek = addManilaDays(today, -sinceMonday);
  const first = new Date(thisWeek.getTime() - (weeks - 1) * WEEK_MS);
  const rows = await withMerchantContext(
    db,
    merchantId,
    (tx) => tx.$queryRaw<{ week: number; n: number; avg: number }[]>`
      SELECT floor(extract(epoch FROM created_at - ${first}::timestamptz) / ${WEEK_MS / 1000})::int AS week,
             count(*)::int AS n, avg(rating)::float8 AS avg
      FROM reviews
      WHERE merchant_id = ${merchantId}::uuid AND target = 'merchant' AND NOT is_hidden
        AND created_at >= ${first}
      GROUP BY 1`,
  );
  const byWeek = new Map(rows.map((r) => [r.week, r]));
  return Array.from({ length: weeks }, (_, i) => {
    const r = byWeek.get(i);
    return {
      weekStart: manilaDateKey(new Date(first.getTime() + i * WEEK_MS)),
      count: r?.n ?? 0,
      average: r ? Math.round(r.avg * 100) / 100 : null,
    };
  });
}

export async function createReview(
  deps: { db: Db; storage: Storage },
  userId: string,
  input: z.output<typeof createReviewInputSchema>,
  now = new Date(),
): Promise<ReviewRow> {
  const order = await deps.db.order.findUnique({
    where: { id: input.orderId },
    select: {
      id: true,
      code: true,
      customerId: true,
      status: true,
      deliveredAt: true,
      merchantId: true,
      riderId: true,
      rider: { select: { userId: true } },
      merchant: { select: { name: true } },
    },
  });
  if (order?.customerId !== userId) throw new AppError('NOT_FOUND', 'Order not found');
  if (order.status !== 'delivered' || !order.deliveredAt) {
    throw new AppError('CONFLICT', 'You can rate an order after it is delivered');
  }
  if (now.getTime() - order.deliveredAt.getTime() > REVIEW_WINDOW_DAYS * 86_400_000) {
    throw new AppError('CONFLICT', `Orders can be rated for ${REVIEW_WINDOW_DAYS} days`);
  }
  if (input.target === 'rider' && !order.riderId) {
    throw new AppError('VALIDATION_FAILED', 'This order had no rider', { field: 'target' });
  }
  // Nobody rates themselves: staff ordering from their own store, or a rider's own order.
  const self =
    input.target === 'rider'
      ? order.rider?.userId === userId
      : (await deps.db.merchantStaff.count({
          where: { merchantId: order.merchantId, userId, isActive: true },
        })) > 0;
  if (self) throw new AppError('FORBIDDEN', 'You cannot rate yourself');
  await assertOwnUploads(deps.storage, 'public', reviewPhotoPrefix(userId), input.photoFileKeys);

  try {
    return await deps.db.$transaction(async (tx) => {
      const r = await tx.review.create({
        data: {
          orderId: order.id,
          authorId: userId,
          target: input.target,
          ...(input.target === 'rider'
            ? { riderId: order.riderId }
            : { merchantId: order.merchantId }),
          rating: input.rating,
          comment: input.comment || null,
          photoUrls: input.photoFileKeys.map((k) => deps.storage.publicUrl(k)),
          createdAt: now,
        },
        include: reviewInclude,
      });
      if (r.target === 'merchant') {
        await writeEvent(tx, {
          event: SocketEvent.NOTIFICATION_CREATED,
          aggregateType: 'review',
          aggregateId: r.id,
          version: 0,
          data: {},
          rooms: [],
          push: {
            userIds: await merchantStaffUserIds(tx, order.merchantId),
            titleKey: 'notifications:newReview.title',
            bodyKey: 'notifications:newReview.body',
            params: { code: order.code, rating: r.rating },
            category: 'order',
            app: 'merchant',
            dedupeKey: `review:${r.id}`,
          },
          occurredAt: now,
        });
      }
      await refreshRating(tx, r);
      return r;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError('CONFLICT', 'You already rated this');
    throw err;
  }
}

/** The store's one public answer; sending it again replaces the text. */
export async function replyToReview(
  tx: Tx,
  a: { merchantId: string; reviewId: string; userId: string; reply: string },
): Promise<ReviewRow> {
  const r = await tx.review.findFirst({
    where: { id: a.reviewId, merchantId: a.merchantId, target: 'merchant' },
    select: { id: true, authorId: true, isHidden: true, merchant: { select: { name: true } } },
  });
  if (!r) throw new AppError('NOT_FOUND', 'Review not found');
  if (r.isHidden) throw new AppError('CONFLICT', 'This review was removed');
  await tx.reviewReply.upsert({
    where: { reviewId: r.id },
    create: { reviewId: r.id, authorId: a.userId, body: a.reply },
    update: { authorId: a.userId, body: a.reply, createdAt: new Date() },
  });
  await writeEvent(tx, {
    event: SocketEvent.NOTIFICATION_CREATED,
    aggregateType: 'review',
    aggregateId: r.id,
    version: 1,
    data: {},
    rooms: [],
    push: {
      userIds: [r.authorId],
      titleKey: 'notifications:reviewReply.title',
      bodyKey: 'notifications:reviewReply.body',
      params: { store: r.merchant?.name ?? '', text: a.reply.slice(0, 120) },
      category: 'order',
      app: 'customer',
      // Once: editing the answer doesn't notify again.
      dedupeKey: `review:${r.id}:reply`,
    },
  });
  return tx.review.findUniqueOrThrow({ where: { id: r.id }, include: reviewInclude });
}

/** Store reviews are public, so anyone may report them; a rider's only that rider. */
export async function flagReview(
  db: Db,
  userId: string,
  reviewId: string,
  f: { reason: ReviewFlagReason; note?: string },
): Promise<void> {
  const r = await db.review.findUnique({
    where: { id: reviewId },
    select: {
      target: true,
      authorId: true,
      isHidden: true,
      rider: { select: { userId: true } },
    },
  });
  if (!r || r.isHidden || (r.target === 'rider' && r.rider?.userId !== userId)) {
    throw new AppError('NOT_FOUND', 'Review not found');
  }
  if (r.authorId === userId) throw new AppError('CONFLICT', 'This is your own review');
  // Reporting twice changes nothing.
  await db.reviewFlag.upsert({
    where: { reviewId_reporterId: { reviewId, reporterId: userId } },
    create: { reviewId, reporterId: userId, reason: f.reason, note: f.note ?? null },
    update: {},
  });
}

/** Admin decision; settles every open report on the review. */
export async function moderateReview(
  tx: Tx,
  reviewId: string,
  hidden: boolean,
  adminId: string,
  now = new Date(),
): Promise<ReviewRow> {
  const found = await tx.review.findUnique({ where: { id: reviewId }, select: { id: true } });
  if (!found) throw new AppError('NOT_FOUND', 'Review not found');
  const r = await tx.review.update({
    where: { id: reviewId },
    data: { isHidden: hidden },
    include: reviewInclude,
  });
  await tx.reviewFlag.updateMany({
    where: { reviewId, status: 'open' },
    data: {
      status: hidden ? 'upheld' : 'dismissed',
      resolvedById: adminId,
      resolvedAt: now,
    },
  });
  await refreshRating(tx, r);
  return r;
}
