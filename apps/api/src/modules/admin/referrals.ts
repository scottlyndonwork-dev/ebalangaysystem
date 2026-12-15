import {
  type AdminReferral,
  adminReferralSchema,
  adminReferralsQuerySchema,
  cursorPageSchema,
  decideReferralInputSchema,
  idParamsSchema,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import type { Prisma } from '../../generated/prisma/client.js';
import { writeAudit } from '../../lib/audit.js';
import { AppError } from '../../lib/errors.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { authOf } from '../../plugins/auth.js';
import { cursorArgs, pageOf } from '../catalog/service.js';
import { referralInclude } from '../referrals/service.js';

const tags = ['admin-referrals'];

const fullName = (u: { firstName: string; lastName: string }) =>
  `${u.firstName} ${u.lastName}`.trim();

const toAdminReferral = (
  r: Prisma.ReferralGetPayload<{ include: typeof referralInclude }>,
): AdminReferral => ({
  id: r.id,
  kind: r.kind as AdminReferral['kind'],
  status: r.status as AdminReferral['status'],
  code: r.code,
  referrerId: r.referrerId,
  referrerName: r.referrerMerchant?.name ?? fullName(r.referrer),
  refereeId: r.refereeId,
  refereeName: r.refereeMerchant?.name ?? fullName(r.referee),
  referrerMerchantId: r.referrerMerchantId,
  refereeMerchantId: r.refereeMerchantId,
  flagReasons: r.flagReasons as AdminReferral['flagReasons'],
  rewardPoints: r.rewardPoints,
  rewardCentavos: Number(r.rewardCentavos),
  qualifiedAt: r.qualifiedAt?.toISOString() ?? null,
  rewardedAt: r.rewardedAt?.toISOString() ?? null,
  reviewedAt: r.reviewedAt?.toISOString() ?? null,
  reviewNote: r.reviewNote,
  createdAt: r.createdAt.toISOString(),
});

/** Referrals held by the fraud checks. Mounted inside adminRoutes; decisions are audit-logged. */
export async function adminReferralRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/referrals',
    {
      schema: {
        tags,
        querystring: adminReferralsQuerySchema,
        response: { 200: cursorPageSchema(adminReferralSchema) },
      },
    },
    async (req) => {
      const { cursor, limit, status, kind } = req.query;
      // Oldest first: it is a queue.
      const rows = await app.db.referral.findMany({
        where: { status, kind },
        orderBy: { id: 'asc' },
        take: limit + 1,
        ...cursorArgs(cursor),
        include: referralInclude,
      });
      const page = pageOf(rows, limit);
      return { items: page.items.map(toAdminReferral), nextCursor: page.nextCursor };
    },
  );

  /** Approving puts it back in line and the worker pays it; rejecting also works before the target. */
  r.post(
    '/referrals/:id/decide',
    {
      schema: {
        tags,
        params: idParamsSchema,
        body: decideReferralInputSchema,
        response: { 200: adminReferralSchema },
      },
    },
    async (req) => {
      const { id } = req.params;
      const { approve, note } = req.body;
      return app.db.$transaction(async (tx) => {
        const { count } = await tx.referral.updateMany({
          where: { id, status: approve ? 'review' : { in: ['review', 'pending'] } },
          data: {
            status: approve ? 'pending' : 'rejected',
            reviewedById: authOf(req).userId,
            reviewedAt: new Date(),
            reviewNote: note,
          },
        });
        const row = await tx.referral.findUnique({ where: { id }, include: referralInclude });
        if (!row) throw new AppError('NOT_FOUND', 'Referral not found');
        if (!count) throw new AppError('CONFLICT', 'This referral was already settled');
        await writeAudit(tx, req, {
          action: approve ? 'referral.approve' : 'referral.reject',
          targetType: 'referral',
          targetId: id,
          metadata: { note, flagReasons: row.flagReasons },
        });
        return toAdminReferral(row);
      });
    },
  );
}
