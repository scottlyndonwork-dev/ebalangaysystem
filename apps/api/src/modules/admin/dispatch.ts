import {
  adminAssignRiderInputSchema,
  cursorPageSchema,
  type DispatchOutcome,
  dispatchAttemptQuerySchema,
  dispatchAttemptSchema,
  dispatchQueueItemSchema,
  dispatchQueueQuerySchema,
  idParamsSchema,
  requireDeliveryOtpInputSchema,
  riderJobSchema,
  riderTrustScoreOverrideInputSchema,
  riderTrustScoreSchema,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import { writeAudit } from '../../lib/audit.js';
import { AppError } from '../../lib/errors.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { authOf } from '../../plugins/auth.js';
import { assignDelivery } from '../dispatch/assign.js';
import { loadJob, toRiderJob } from '../dispatch/job.js';
import { DELIVERY_SEARCHING } from '../dispatch/legs.js';
import { effectiveTrustScore } from '../dispatch/ranking.js';

const tags = ['admin-dispatch'];

/** The OTP is decided at pickup: the flag only matters until then. */
const OTP_SETTABLE = [
  'pending_payment',
  'placed',
  'confirmed',
  'preparing',
  'ready',
  'rider_assigned',
  'rider_at_merchant',
] as const;

const iso = (d: Date | null) => d?.toISOString() ?? null;

/**
 * Dispatch ops: the queue of deliveries still looking for a rider, their attempt log, manual
 * assign / reassign, the delivery-code flag and the rider Trust Score override. Mounted inside
 * adminRoutes (IP allowlist + admin + TOTP); every change is audit-logged.
 */
export async function adminDispatchRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/dispatch/queue',
    {
      schema: {
        tags,
        querystring: dispatchQueueQuerySchema,
        response: { 200: cursorPageSchema(dispatchQueueItemSchema) },
      },
    },
    async (req) => {
      const { cursor, limit, state, zoneId } = req.query;
      const rows = await app.db.delivery.findMany({
        where: {
          riderId: null,
          status: { in: [...DELIVERY_SEARCHING] },
          ...(state === 'escalated' ? { escalatedAt: { not: null } } : {}),
          ...(state === 'searching' ? { escalatedAt: null } : {}),
          ...(zoneId ? { zoneId } : {}),
          ...(cursor ? { id: { gt: cursor } } : {}),
        },
        orderBy: { id: 'asc' },
        take: limit + 1,
        include: {
          _count: { select: { offers: true } },
          legs: {
            where: { kind: 'pickup', status: { not: 'skipped' } },
            orderBy: { sequence: 'asc' },
            select: {
              order: {
                select: {
                  id: true,
                  code: true,
                  status: true,
                  merchant: { select: { name: true } },
                },
              },
            },
          },
        },
      });
      const page = rows.slice(0, limit);
      return {
        items: page.map((d) => ({
          deliveryId: d.id,
          zoneId: d.zoneId,
          status: d.status,
          searchStartedAt: iso(d.searchStartedAt),
          searchRadiusM: d.searchRadiusM,
          escalatedAt: iso(d.escalatedAt),
          createdAt: d.createdAt.toISOString(),
          offersMade: d._count.offers,
          orders: d.legs.map(({ order: o }) => ({
            orderId: o.id,
            code: o.code,
            status: o.status,
            merchantName: o.merchant.name,
          })),
        })),
        nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
      };
    },
  );

  r.get(
    '/deliveries/:id/attempts',
    {
      schema: {
        tags,
        params: idParamsSchema,
        querystring: dispatchAttemptQuerySchema,
        response: { 200: cursorPageSchema(dispatchAttemptSchema) },
      },
    },
    async (req) => {
      const { cursor, limit } = req.query;
      const exists = await app.db.delivery.count({ where: { id: req.params.id } });
      if (!exists) throw new AppError('NOT_FOUND', 'Delivery not found');
      const rows = await app.db.dispatchAttempt.findMany({
        where: { deliveryId: req.params.id, ...(cursor ? { id: { gt: cursor } } : {}) },
        orderBy: { id: 'asc' },
        take: limit + 1,
      });
      const page = rows.slice(0, limit);
      return {
        items: page.map((a) => ({
          id: a.id,
          deliveryId: a.deliveryId,
          orderId: a.orderId,
          riderId: a.riderId,
          offerId: a.offerId,
          round: a.round,
          radiusM: a.radiusM,
          rank: a.rank,
          distanceM: a.distanceM,
          outcome: a.outcome as DispatchOutcome,
          reason: a.reason,
          startedAt: a.startedAt.toISOString(),
          endedAt: iso(a.endedAt),
        })),
        nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
      };
    },
  );

  r.post(
    '/deliveries/:id/assign',
    {
      schema: {
        tags,
        params: idParamsSchema,
        body: adminAssignRiderInputSchema,
        response: { 200: riderJobSchema },
      },
    },
    async (req) => {
      const { riderId, reason } = req.body;
      const deliveryId = req.params.id;
      return app.db.$transaction(async (tx) => {
        const exists = await tx.delivery.count({ where: { id: deliveryId } });
        if (!exists) throw new AppError('NOT_FOUND', 'Delivery not found');
        const rider = await tx.rider.count({ where: { id: riderId } });
        if (!rider) throw new AppError('NOT_FOUND', 'Rider not found');
        const res = await assignDelivery(tx, {
          deliveryId,
          riderId,
          actor: 'admin',
          actorUserId: authOf(req).userId,
          reason,
          now: new Date(),
          requireOnline: true,
        });
        await writeAudit(tx, req, {
          action: res.mode === 'assigned' ? 'dispatch.assign' : 'dispatch.reassign',
          targetType: 'delivery',
          targetId: deliveryId,
          metadata: {
            riderId,
            previousRiderId: res.previousRiderId,
            orderIds: res.orderIds,
            reason,
          },
        });
        return toRiderJob(await loadJob(tx, deliveryId));
      });
    },
  );

  r.post(
    '/orders/:id/require-otp',
    { schema: { tags, params: idParamsSchema, body: requireDeliveryOtpInputSchema } },
    async (req, reply) => {
      const orderId = req.params.id;
      await app.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
        const o = await tx.order.findUnique({
          where: { id: orderId },
          select: { status: true, deliveryOtpRequired: true, merchantId: true },
        });
        if (!o) throw new AppError('NOT_FOUND', 'Order not found');
        if (!(OTP_SETTABLE as readonly string[]).includes(o.status)) {
          throw new AppError('CONFLICT', 'The order is already picked up or closed');
        }
        if (!o.deliveryOtpRequired) {
          await tx.order.update({ where: { id: orderId }, data: { deliveryOtpRequired: true } });
        }
        await writeAudit(tx, req, {
          action: 'order.require_otp',
          targetType: 'order',
          targetId: orderId,
          merchantId: o.merchantId,
          metadata: { reason: req.body.reason, alreadySet: o.deliveryOtpRequired },
        });
      });
      return reply.code(204).send();
    },
  );

  r.patch(
    '/riders/:id/trust-score',
    {
      schema: {
        tags,
        params: idParamsSchema,
        body: riderTrustScoreOverrideInputSchema,
        response: { 200: riderTrustScoreSchema },
      },
    },
    async (req) => {
      const riderId = req.params.id;
      const { score, note } = req.body;
      return app.db.$transaction(async (tx) => {
        const before = await tx.rider.findUnique({
          where: { id: riderId },
          select: { trustScoreOverride: true },
        });
        if (!before) throw new AppError('NOT_FOUND', 'Rider not found');
        const r = await tx.rider.update({
          where: { id: riderId },
          data: { trustScoreOverride: score, version: { increment: 1 } },
          select: { trustScore: true, trustScoreOverride: true },
        });
        await writeAudit(tx, req, {
          action: 'rider.trust_score.override',
          targetType: 'rider',
          targetId: riderId,
          metadata: { from: before.trustScoreOverride, to: score, note },
        });
        return {
          riderId,
          trustScore: r.trustScore,
          trustScoreOverride: r.trustScoreOverride,
          effectiveTrustScore: effectiveTrustScore(r.trustScore, r.trustScoreOverride),
        };
      });
    },
  );
}
