import {
  cursorPageSchema,
  idParamsSchema,
  moderateReviewInputSchema,
  orderReviewSchema,
  type ReviewFlagReason,
  reviewFlagSchema,
  reviewFlagsQuerySchema,
  type ReviewFlagStatus,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import { writeAudit } from '../../lib/audit.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { authOf } from '../../plugins/auth.js';
import { cursorArgs, pageOf } from '../catalog/service.js';
import { moderateReview, reviewInclude, toOrderReview } from '../reviews/service.js';

const tags = ['admin-reviews'];

/** Reported reviews. Mounted inside adminRoutes; decisions are audit-logged. */
export async function adminReviewRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/review-flags',
    {
      schema: {
        tags,
        querystring: reviewFlagsQuerySchema,
        response: { 200: cursorPageSchema(reviewFlagSchema) },
      },
    },
    async (req) => {
      const { cursor, limit, status } = req.query;
      // Oldest first: it is a queue.
      const rows = await app.db.reviewFlag.findMany({
        where: { status },
        orderBy: { id: 'asc' },
        take: limit + 1,
        ...cursorArgs(cursor),
        include: { review: { include: reviewInclude } },
      });
      const page = pageOf(rows, limit);
      return {
        items: page.items.map((f) => ({
          id: f.id,
          reporterId: f.reporterId,
          reason: f.reason as ReviewFlagReason,
          note: f.note,
          status: f.status as ReviewFlagStatus,
          createdAt: f.createdAt.toISOString(),
          review: { ...toOrderReview(f.review), authorId: f.review.authorId },
        })),
        nextCursor: page.nextCursor,
      };
    },
  );

  r.post(
    '/reviews/:id/moderate',
    {
      schema: {
        tags,
        params: idParamsSchema,
        body: moderateReviewInputSchema,
        response: { 200: orderReviewSchema },
      },
    },
    async (req) => {
      const { hidden, note } = req.body;
      return app.db.$transaction(async (tx) => {
        // Audit first: recounting the rating locks the store or rider, so it comes last.
        await writeAudit(tx, req, {
          action: hidden ? 'review.hide' : 'review.keep',
          targetType: 'review',
          targetId: req.params.id,
          metadata: { note },
        });
        return toOrderReview(await moderateReview(tx, req.params.id, hidden, authOf(req).userId));
      });
    },
  );
}
