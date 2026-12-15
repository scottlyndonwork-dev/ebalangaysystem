import {
  type AdminRefund,
  adminRefundSchema,
  completeRefundInputSchema,
  createRefundInputSchema,
  cursorPageSchema,
  failRefundInputSchema,
  Headers,
  idParamsSchema,
  refundQuerySchema,
} from '@ebalangay/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Tx } from '../../db.js';
import type { Refund } from '../../generated/prisma/client.js';
import { writeAudit } from '../../lib/audit.js';
import { AppError } from '../../lib/errors.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { isUniqueViolation } from '../orders/place.js';
import { idempotencyHeaders } from '../orders/routes.js';
import { completeRefund, createRefund, failRefund, toAdminRefund } from '../refunds/service.js';

const tags = ['admin-refunds'];

const audit = (tx: Tx, req: FastifyRequest, action: string, r: Refund) =>
  writeAudit(tx, req, {
    action: `refund.${action}`,
    targetType: 'refund',
    targetId: r.id,
    metadata: {
      orderId: r.orderId,
      amountCentavos: Number(r.amountCentavos),
      destination: r.destination,
      fundedBy: r.fundedBy,
      ...(r.providerRef ? { reference: r.providerRef } : {}),
    },
  });

/** Refunds decided by ops. Mounted inside adminRoutes; every change is audit-logged. */
export async function adminRefundRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/refunds',
    {
      schema: {
        tags,
        querystring: refundQuerySchema,
        response: { 200: cursorPageSchema(adminRefundSchema) },
      },
    },
    async (req) => {
      const { cursor, limit, status, orderId } = req.query;
      const rows = await app.db.refund.findMany({
        where: {
          ...(status ? { status } : {}),
          ...(orderId ? { orderId } : {}),
          ...(cursor ? { id: { gt: cursor } } : {}),
        },
        orderBy: { id: 'asc' },
        take: limit + 1,
      });
      const page = rows.slice(0, limit);
      return {
        items: page.map(toAdminRefund),
        nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
      };
    },
  );

  r.post(
    '/orders/:id/refunds',
    {
      schema: {
        tags,
        params: idParamsSchema,
        headers: idempotencyHeaders,
        body: createRefundInputSchema,
        response: { 200: adminRefundSchema, 201: adminRefundSchema },
      },
    },
    async (req, reply) => {
      const { refund, created } = await app.db.$transaction(async (tx) => {
        const res = await createRefund(tx, {
          orderId: req.params.id,
          input: req.body,
          idempotencyKey: req.headers[Headers.IDEMPOTENCY_KEY],
          requestedById: req.auth?.userId ?? null,
        });
        if (res.created) await audit(tx, req, 'create', res.refund);
        return res;
      });
      return reply.code(created ? 201 : 200).send(toAdminRefund(refund));
    },
  );

  r.post(
    '/refunds/:id/complete',
    {
      schema: {
        tags,
        params: idParamsSchema,
        body: completeRefundInputSchema,
        response: { 200: adminRefundSchema },
      },
    },
    async (req): Promise<AdminRefund> => {
      try {
        const refund = await app.db.$transaction(async (tx) => {
          const done = await completeRefund(tx, req.params.id, req.body.reference);
          await audit(tx, req, 'complete', done);
          return done;
        });
        return toAdminRefund(refund);
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new AppError('CONFLICT', 'This reference already belongs to another refund');
        }
        throw err;
      }
    },
  );

  r.post(
    '/refunds/:id/fail',
    {
      schema: {
        tags,
        params: idParamsSchema,
        body: failRefundInputSchema,
        response: { 200: adminRefundSchema },
      },
    },
    async (req): Promise<AdminRefund> => {
      const refund = await app.db.$transaction(async (tx) => {
        const closed = await failRefund(tx, req.params.id, req.body.note);
        await audit(tx, req, 'fail', closed);
        return closed;
      });
      return toAdminRefund(refund);
    },
  );
}
