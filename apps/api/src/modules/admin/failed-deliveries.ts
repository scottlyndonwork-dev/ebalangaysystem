import {
  cursorPageSchema,
  decideFailedDeliveryInputSchema,
  type FailedDelivery,
  failedDeliveryQuerySchema,
  failedDeliverySchema,
  type FailurePayStatus,
  idParamsSchema,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Db } from '../../db.js';
import { writeAudit } from '../../lib/audit.js';
import { AppError } from '../../lib/errors.js';
import type { Storage } from '../../lib/storage.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { decideFailurePay, failurePayAmounts } from '../orders/failure-pay.js';
import { loadOrder, type OrderRow } from '../orders/service.js';

const tags = ['admin-failed-deliveries'];

const toFailedDelivery = (o: OrderRow): FailedDelivery => {
  const amounts = failurePayAmounts(o);
  return {
    orderId: o.id,
    code: o.code,
    merchantId: o.merchantId,
    riderId: o.riderId,
    customerId: o.customerId,
    reason: o.cancelReason,
    status: o.failurePay as FailurePayStatus,
    riderPayCentavos: Number(amounts.rider),
    storePayCentavos: Number(amounts.store),
    failedAt: o.failedAt?.toISOString() ?? null,
  };
};

async function photoUrl(db: Db, storage: Storage, orderId: string): Promise<string | null> {
  const proof = await db.deliveryProof.findFirst({
    where: { type: 'failed_attempt_photo', leg: { orderId } },
    orderBy: { id: 'desc' },
    select: { fileKey: true },
  });
  return proof?.fileKey ? (await storage.presignDownload(proof.fileKey, 300)).url : null;
}

/** Pay for failed deliveries. Mounted inside adminRoutes; decisions are audit-logged. */
export async function adminFailedDeliveryRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/failed-deliveries',
    {
      schema: {
        tags,
        querystring: failedDeliveryQuerySchema,
        response: { 200: cursorPageSchema(failedDeliverySchema) },
      },
    },
    async (req) => {
      const { cursor, limit, status, riderId } = req.query;
      const ids = await app.db.order.findMany({
        where: {
          failurePay: status,
          ...(riderId ? { riderId } : {}),
          ...(cursor ? { id: { gt: cursor } } : {}),
        },
        orderBy: { id: 'asc' },
        take: limit + 1,
        select: { id: true },
      });
      const page = ids.slice(0, limit);
      const rows = await Promise.all(page.map(({ id }) => loadOrder(app.db, { id })));
      return {
        items: rows.map(toFailedDelivery),
        nextCursor: ids.length > limit ? (page.at(-1)?.id ?? null) : null,
      };
    },
  );

  r.get(
    '/failed-deliveries/:id/photo',
    {
      schema: { tags, params: idParamsSchema, response: { 200: z.object({ url: z.string() }) } },
    },
    async (req) => {
      const url = await photoUrl(app.db, app.storage, req.params.id);
      if (!url) throw new AppError('NOT_FOUND', 'The rider took no photo');
      return { url };
    },
  );

  r.post(
    '/failed-deliveries/:id/decide',
    {
      schema: {
        tags,
        params: idParamsSchema,
        body: decideFailedDeliveryInputSchema,
        response: { 200: failedDeliverySchema },
      },
    },
    async (req) => {
      const { payRider, payStore, note } = req.body;
      return app.db.$transaction(async (tx) => {
        const o = await decideFailurePay(tx, req.params.id, {
          rider: payRider,
          store: payStore,
          note,
        });
        await writeAudit(tx, req, {
          action: 'order.failure_pay.decide',
          targetType: 'order',
          targetId: o.id,
          merchantId: o.merchantId,
          metadata: { riderId: o.riderId, payRider, payStore, note },
        });
        return toFailedDelivery(o);
      });
    },
  );
}
