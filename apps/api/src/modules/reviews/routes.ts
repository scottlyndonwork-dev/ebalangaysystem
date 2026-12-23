import {
  createReviewInputSchema,
  cursorPageSchema,
  flagReviewInputSchema,
  idParamsSchema,
  listReviewsQuerySchema,
  merchantReviewSchema,
  merchantReviewsQuerySchema,
  myReviewsQuerySchema,
  orderReviewSchema,
  ratingSummarySchema,
  ratingTrendQuerySchema,
  ratingTrendSchema,
  replyReviewInputSchema,
  reviewSchema,
  riderReviewSchema,
  uploadedPhotoSchema,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { withMerchantContext } from '../../db.js';
import { registerPhotoUpload, storeUserPhoto } from '../../lib/upload.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { authOf, requireAuth, requireMerchantPermission, requireRole } from '../../plugins/auth.js';
import { cursorArgs, pageOf } from '../catalog/service.js';
import { riderOf } from '../dispatch/offers.js';
import {
  createReview,
  flagReview,
  ratingSummary,
  ratingTrend,
  replyToReview,
  reviewInclude,
  reviewPhotoPrefix,
  toOrderReview,
  toReview,
  toRiderReview,
} from './service.js';

const tags = ['reviews'];
const merchantParams = z.object({ merchantId: z.uuid() });

/** /v1/reviews — the customer's own reviews, and reporting one. */
export async function reviewRoutes(app: FastifyInstance): Promise<void> {
  await registerPhotoUpload(app);
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    '/photos',
    { schema: { tags, response: { 201: uploadedPhotoSchema } }, preHandler: requireAuth },
    async (req, reply) => {
      const prefix = reviewPhotoPrefix(authOf(req).userId);
      return reply.status(201).send(await storeUserPhoto(app.storage, 'public', prefix, req));
    },
  );

  r.post(
    '/',
    {
      schema: { tags, body: createReviewInputSchema, response: { 201: orderReviewSchema } },
      preHandler: requireAuth,
    },
    async (req, reply) => {
      const row = await createReview(app, authOf(req).userId, req.body);
      return reply.status(201).send(toOrderReview(row));
    },
  );

  r.get(
    '/',
    {
      schema: {
        tags,
        querystring: myReviewsQuerySchema,
        response: { 200: cursorPageSchema(orderReviewSchema) },
      },
      preHandler: requireAuth,
    },
    async (req) => {
      const { cursor, limit, orderId } = req.query;
      const rows = await app.db.review.findMany({
        where: { authorId: authOf(req).userId, ...(orderId ? { orderId } : {}) },
        orderBy: { id: 'desc' },
        take: limit + 1,
        ...cursorArgs(cursor),
        include: reviewInclude,
      });
      const page = pageOf(rows, limit);
      return { items: page.items.map(toOrderReview), nextCursor: page.nextCursor };
    },
  );

  r.post(
    '/:id/flag',
    {
      schema: { tags, params: idParamsSchema, body: flagReviewInputSchema },
      preHandler: requireAuth,
    },
    async (req, reply) => {
      await flagReview(app.db, authOf(req).userId, req.params.id, req.body);
      return reply.status(204).send();
    },
  );
}

/** /v1/stores/:merchantId/reviews — public. */
export async function storeReviewRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/:merchantId/reviews/summary',
    { schema: { tags, params: merchantParams, response: { 200: ratingSummarySchema } } },
    async (req) => ratingSummary(app.db, req.params.merchantId),
  );

  r.get(
    '/:merchantId/reviews',
    {
      schema: {
        tags,
        params: merchantParams,
        querystring: listReviewsQuerySchema,
        response: { 200: cursorPageSchema(reviewSchema) },
      },
    },
    async (req) => {
      const { cursor, limit, rating, withPhotos } = req.query;
      const rows = await app.db.review.findMany({
        where: {
          merchantId: req.params.merchantId,
          merchant: { status: 'active' },
          target: 'merchant',
          isHidden: false,
          ...(rating ? { rating } : {}),
          ...(withPhotos === undefined ? {} : { photoUrls: { isEmpty: !withPhotos } }),
        },
        orderBy: { id: 'desc' },
        take: limit + 1,
        ...cursorArgs(cursor),
        include: reviewInclude,
      });
      const page = pageOf(rows, limit);
      return { items: page.items.map(toReview), nextCursor: page.nextCursor };
    },
  );
}

/** /v1/merchants/:merchantId/reviews — the store reads and answers its reviews. */
export async function merchantReviewRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/:merchantId/reviews',
    {
      schema: {
        tags,
        params: merchantParams,
        querystring: merchantReviewsQuerySchema,
        response: { 200: cursorPageSchema(merchantReviewSchema) },
      },
      preHandler: requireMerchantPermission(),
    },
    async (req) => {
      const { merchantId } = req.params;
      const { cursor, limit, rating, withPhotos, unanswered } = req.query;
      // Anyone on the team, past members included: a report stays the store's report.
      const team = await app.db.merchantStaff.findMany({
        where: { merchantId },
        select: { userId: true },
      });
      const rows = await withMerchantContext(app.db, merchantId, (tx) =>
        tx.review.findMany({
          where: {
            merchantId,
            target: 'merchant',
            ...(rating ? { rating } : {}),
            ...(withPhotos === undefined ? {} : { photoUrls: { isEmpty: !withPhotos } }),
            ...(unanswered ? { isHidden: false, reply: null } : {}),
          },
          orderBy: { id: 'desc' },
          take: limit + 1,
          ...cursorArgs(cursor),
          include: {
            ...reviewInclude,
            flags: {
              where: { reporterId: { in: team.map((t) => t.userId) } },
              select: { id: true },
              take: 1,
            },
          },
        }),
      );
      const page = pageOf(rows, limit);
      return {
        items: page.items.map((r) => ({ ...toOrderReview(r), flagged: r.flags.length > 0 })),
        nextCursor: page.nextCursor,
      };
    },
  );

  r.get(
    '/:merchantId/reviews/trend',
    {
      schema: {
        tags,
        params: merchantParams,
        querystring: ratingTrendQuerySchema,
        response: { 200: ratingTrendSchema },
      },
      preHandler: requireMerchantPermission(),
    },
    async (req) => ({ weeks: await ratingTrend(app.db, req.params.merchantId, req.query.weeks) }),
  );

  r.put(
    '/:merchantId/reviews/:reviewId/reply',
    {
      schema: {
        tags,
        params: merchantParams.extend({ reviewId: z.uuid() }),
        body: replyReviewInputSchema,
        response: { 200: orderReviewSchema },
      },
      preHandler: requireMerchantPermission('orders.manage'),
    },
    async (req) => {
      const { merchantId, reviewId } = req.params;
      const row = await withMerchantContext(app.db, merchantId, (tx) =>
        replyToReview(tx, {
          merchantId,
          reviewId,
          userId: authOf(req).userId,
          reply: req.body.reply,
        }),
      );
      return toOrderReview(row);
    },
  );
}

/** /v1/rider/reviews — what customers said, without saying who. */
export async function riderReviewRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  r.get(
    '/',
    {
      schema: {
        tags,
        querystring: myReviewsQuerySchema.omit({ orderId: true }),
        response: { 200: cursorPageSchema(riderReviewSchema) },
      },
      preHandler: requireRole('rider'),
    },
    async (req) => {
      const { cursor, limit } = req.query;
      const rider = await riderOf(app.db, authOf(req).userId);
      const rows = await app.db.review.findMany({
        where: { riderId: rider.id, target: 'rider', isHidden: false },
        orderBy: { id: 'desc' },
        take: limit + 1,
        ...cursorArgs(cursor),
        include: reviewInclude,
      });
      const page = pageOf(rows, limit);
      return { items: page.items.map(toRiderReview), nextCursor: page.nextCursor };
    },
  );
}
