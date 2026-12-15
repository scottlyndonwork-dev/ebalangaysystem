import {
  codRemittanceSchema,
  codSummarySchema,
  createCodRemittanceInputSchema,
  riderCodQuerySchema,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import { AppError } from '../../lib/errors.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { authOf, requireRole } from '../../plugins/auth.js';
import { riderOf } from '../dispatch/offers.js';
import {
  applyRemittance,
  pendingRemittanceCentavos,
  postRemittance,
  toCodRemittance,
} from './cod.js';

/** /v1/rider/cod — cash on hand from COD orders and remitting it. */
export async function riderCodRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ['rider-cod'];
  const riderOnly = requireRole('rider');

  r.get(
    '/',
    {
      schema: { tags, querystring: riderCodQuerySchema, response: { 200: codSummarySchema } },
      preHandler: riderOnly,
    },
    async (req) => {
      const { cursor, limit } = req.query;
      const { id: riderId } = await riderOf(app.db, authOf(req).userId);
      const [rider, pending, rows] = await Promise.all([
        app.db.rider.findUniqueOrThrow({
          where: { id: riderId },
          select: { codBalanceCentavos: true, codLimitCentavos: true },
        }),
        pendingRemittanceCentavos(app.db, riderId),
        app.db.codCollection.findMany({
          where: { riderId, remittanceId: null, ...(cursor ? { id: { lt: cursor } } : {}) },
          orderBy: { id: 'desc' },
          take: limit + 1,
          include: { order: { select: { code: true } } },
        }),
      ]);
      const page = rows.slice(0, limit);
      return {
        balanceCentavos: Number(rider.codBalanceCentavos),
        limitCentavos: Number(rider.codLimitCentavos),
        pendingRemittanceCentavos: Number(pending),
        items: page.map((c) => ({
          id: c.id,
          orderId: c.orderId,
          orderCode: c.order.code,
          dueCentavos: Number(c.dueCentavos),
          amountCentavos: Number(c.amountCentavos),
          note: c.note,
          collectedAt: c.collectedAt.toISOString(),
        })),
        nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
      };
    },
  );

  r.post(
    '/remittances',
    {
      schema: {
        tags,
        body: createCodRemittanceInputSchema,
        response: { 201: codRemittanceSchema },
      },
      preHandler: riderOnly,
    },
    async (req, reply) => {
      const { id: riderId } = await riderOf(app.db, authOf(req).userId);
      const row = await app.db.$transaction(async (tx) => {
        // Serializes this rider's remittance requests against each other and admin reviews.
        await tx.$queryRaw`SELECT id FROM riders WHERE id = ${riderId}::uuid FOR UPDATE`;
        const rider = await tx.rider.findUniqueOrThrow({
          where: { id: riderId },
          select: { codBalanceCentavos: true },
        });
        const open = rider.codBalanceCentavos - (await pendingRemittanceCentavos(tx, riderId));
        if (BigInt(req.body.amountCentavos) > open) {
          throw new AppError('VALIDATION_FAILED', 'Amount is more than the cash to remit', {
            field: 'amountCentavos',
            maxCentavos: Number(open > 0n ? open : 0n),
          });
        }
        // Paying from earnings moves no outside money, so there is nothing for ops to check.
        const instant = req.body.method === 'wallet_offset';
        const created = await tx.codRemittance.create({
          data: {
            riderId,
            amountCentavos: BigInt(req.body.amountCentavos),
            method: req.body.method,
            providerRef: req.body.providerRef ?? null,
            ...(instant ? { status: 'confirmed', confirmedAt: new Date() } : {}),
          },
        });
        if (instant) {
          await applyRemittance(tx, created);
          await postRemittance(tx, created);
        }
        return created;
      });
      return reply.code(201).send(toCodRemittance(row));
    },
  );
}
