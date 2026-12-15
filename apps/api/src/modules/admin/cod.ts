import {
  codRemittanceQuerySchema,
  codRemittanceSchema,
  cursorPageSchema,
  formatCentavos,
  idParamsSchema,
  rejectCodRemittanceInputSchema,
  reviewCodRemittanceInputSchema,
  SocketEvent,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import type { Tx } from '../../db.js';
import { writeAudit } from '../../lib/audit.js';
import { AppError } from '../../lib/errors.js';
import { writeEvent } from '../../lib/outbox.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { applyRemittance, postRemittance, toCodRemittance } from '../riders/cod.js';

const tags = ['admin-cod'];

/**
 * The remittance, still pending, with its rider row locked: every remittance change (request,
 * confirm, reject) runs under that lock, so two reviewers can't both apply it.
 */
async function pendingRemittance(tx: Tx, id: string) {
  const found = await tx.codRemittance.findUnique({ where: { id }, select: { riderId: true } });
  if (!found) throw new AppError('NOT_FOUND', 'Remittance not found');
  await tx.$queryRaw`SELECT id FROM riders WHERE id = ${found.riderId}::uuid FOR UPDATE`;
  const r = await tx.codRemittance.findUniqueOrThrow({
    where: { id },
    include: { rider: { select: { userId: true } } },
  });
  if (r.status !== 'pending')
    throw new AppError('CONFLICT', 'This remittance was already reviewed');
  return r;
}

/** Tells the rider the outcome (push only; their app refetches /v1/rider/cod). */
async function notifyRider(
  tx: Tx,
  r: { id: string; amountCentavos: bigint; rider: { userId: string } },
  key: 'codRemittanceConfirmed' | 'codRemittanceRejected',
  reason?: string,
) {
  await writeEvent(tx, {
    event: SocketEvent.NOTIFICATION_CREATED,
    aggregateType: 'cod_remittance',
    aggregateId: r.id,
    version: 1,
    data: {},
    rooms: [],
    push: {
      userIds: [r.rider.userId],
      titleKey: `notifications:${key}.title`,
      bodyKey: `notifications:${key}.body`,
      params: { amount: formatCentavos(Number(r.amountCentavos)), ...(reason ? { reason } : {}) },
      category: 'wallet',
      app: 'rider',
      dedupeKey: `cod-remittance:${r.id}`,
    },
  });
}

/**
 * COD remittance review. Confirming lowers the rider's cash balance and settles their oldest
 * collections; rejecting leaves the balance as it was. Mounted inside adminRoutes; audit-logged.
 */
export async function adminCodRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/cod/remittances',
    {
      schema: {
        tags,
        querystring: codRemittanceQuerySchema,
        response: { 200: cursorPageSchema(codRemittanceSchema) },
      },
    },
    async (req) => {
      const { cursor, limit, status, riderId } = req.query;
      const rows = await app.db.codRemittance.findMany({
        where: {
          ...(status ? { status } : {}),
          ...(riderId ? { riderId } : {}),
          ...(cursor ? { id: { gt: cursor } } : {}),
        },
        orderBy: { id: 'asc' },
        take: limit + 1,
      });
      const page = rows.slice(0, limit);
      return {
        items: page.map(toCodRemittance),
        nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
      };
    },
  );

  r.post(
    '/cod/remittances/:id/confirm',
    {
      schema: {
        tags,
        params: idParamsSchema,
        body: reviewCodRemittanceInputSchema,
        response: { 200: codRemittanceSchema },
      },
    },
    async (req) => {
      const now = new Date();
      return app.db.$transaction(async (tx) => {
        const rem = await pendingRemittance(tx, req.params.id);
        const updated = await tx.codRemittance.update({
          where: { id: rem.id },
          data: { status: 'confirmed', confirmedById: req.auth?.userId ?? null, confirmedAt: now },
        });
        const settled = await applyRemittance(tx, rem);
        await writeAudit(tx, req, {
          action: 'rider.cod_remittance.confirm',
          targetType: 'cod_remittance',
          targetId: rem.id,
          metadata: {
            riderId: rem.riderId,
            amountCentavos: Number(rem.amountCentavos),
            collectionsSettled: settled,
            ...(req.body.note ? { note: req.body.note } : {}),
          },
        });
        await notifyRider(tx, rem, 'codRemittanceConfirmed');
        await postRemittance(tx, rem);
        return toCodRemittance(updated);
      });
    },
  );

  r.post(
    '/cod/remittances/:id/reject',
    {
      schema: {
        tags,
        params: idParamsSchema,
        body: rejectCodRemittanceInputSchema,
        response: { 200: codRemittanceSchema },
      },
    },
    async (req) =>
      app.db.$transaction(async (tx) => {
        const rem = await pendingRemittance(tx, req.params.id);
        const updated = await tx.codRemittance.update({
          where: { id: rem.id },
          data: { status: 'rejected', confirmedById: req.auth?.userId ?? null },
        });
        await writeAudit(tx, req, {
          action: 'rider.cod_remittance.reject',
          targetType: 'cod_remittance',
          targetId: rem.id,
          metadata: {
            riderId: rem.riderId,
            amountCentavos: Number(rem.amountCentavos),
            note: req.body.note,
          },
        });
        await notifyRider(tx, rem, 'codRemittanceRejected', req.body.note);
        return toCodRemittance(updated);
      }),
  );
}
