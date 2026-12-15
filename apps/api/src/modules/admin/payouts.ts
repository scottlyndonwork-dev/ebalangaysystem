import {
  adminPayoutQuerySchema,
  adminPayoutSchema,
  completePayoutInputSchema,
  cursorPageSchema,
  failPayoutInputSchema,
  idParamsSchema,
  payoutDestinationSchema,
  type PayoutMethod,
} from '@ebalangay/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Db, Tx } from '../../db.js';
import type { Payout, Prisma } from '../../generated/prisma/client.js';
import { writeAudit } from '../../lib/audit.js';
import { AppError } from '../../lib/errors.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { authOf } from '../../plugins/auth.js';
import { isUniqueViolation } from '../orders/place.js';
import { accountNumberOf } from '../payouts/accounts.js';
import {
  completePayout,
  failPayout,
  releasePayout,
  startPayout,
  toAdminPayout,
} from '../payouts/service.js';

const tags = ['admin-payouts'];

const audit = (db: Db | Tx, req: FastifyRequest, action: string, p: Payout) =>
  writeAudit(db, req, {
    action: `payout.${action}`,
    targetType: 'payout',
    targetId: p.id,
    metadata: {
      payeeType: p.payeeType,
      payeeId: p.riderId ?? p.merchantId,
      amountCentavos: Number(p.amountCentavos),
      ...(p.providerRef ? { reference: p.providerRef } : {}),
      ...(p.failureReason ? { reason: p.failureReason } : {}),
    },
  });

function queueWhere(queue: 'ready' | 'review' | undefined, now: Date): Prisma.PayoutWhereInput {
  if (!queue) return {};
  if (queue === 'review') {
    return { status: 'pending', reviewReason: { not: null }, reviewedAt: null };
  }
  return {
    status: 'pending',
    AND: [
      { OR: [{ reviewReason: null }, { reviewedAt: { not: null } }] },
      { OR: [{ scheduledFor: null }, { scheduledFor: { lte: now } }] },
    ],
  };
}

/**
 * Sending payouts by hand: start (claim it), read the destination, send the money, then complete
 * with the reference or fail. Mounted inside adminRoutes; every step is audit-logged.
 */
export async function adminPayoutRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/payouts',
    {
      schema: {
        tags,
        querystring: adminPayoutQuerySchema,
        response: { 200: cursorPageSchema(adminPayoutSchema) },
      },
    },
    async (req) => {
      const { cursor, limit, status, payeeType, payeeId, queue } = req.query;
      const rows = await app.db.payout.findMany({
        where: {
          AND: [
            queueWhere(queue, new Date()),
            status ? { status } : {},
            payeeType ? { payeeType } : {},
            payeeId ? { OR: [{ riderId: payeeId }, { merchantId: payeeId }] } : {},
            cursor ? { id: { gt: cursor } } : {},
          ],
        },
        orderBy: { id: 'asc' },
        take: limit + 1,
      });
      const page = rows.slice(0, limit);
      return {
        items: page.map(toAdminPayout),
        nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
      };
    },
  );

  const idRoute = { tags, params: idParamsSchema, response: { 200: adminPayoutSchema } };

  r.post('/payouts/:id/release', { schema: idRoute }, async (req) =>
    app.db.$transaction(async (tx) => {
      const p = await releasePayout(tx, req.params.id, authOf(req).userId);
      await audit(tx, req, 'release', p);
      return toAdminPayout(p);
    }),
  );

  r.post('/payouts/:id/start', { schema: idRoute }, async (req) =>
    app.db.$transaction(async (tx) => {
      const p = await startPayout(tx, req.params.id);
      await audit(tx, req, 'start', p);
      return toAdminPayout(p);
    }),
  );

  r.get(
    '/payouts/:id/destination',
    {
      schema: { tags, params: idParamsSchema, response: { 200: payoutDestinationSchema } },
    },
    async (req) => {
      const p = await app.db.payout.findUnique({
        where: { id: req.params.id },
        include: { payoutAccount: true },
      });
      if (!p?.payoutAccount) throw new AppError('NOT_FOUND', 'Payout not found');
      if (p.status !== 'processing') {
        throw new AppError('CONFLICT', 'Start the payout first', { status: p.status });
      }
      await audit(app.db, req, 'destination.view', p);
      return {
        method: p.payoutAccount.method as PayoutMethod,
        bankCode: p.payoutAccount.bankCode,
        accountName: p.payoutAccount.accountName,
        accountNumber: accountNumberOf(app.env.DATA_ENCRYPTION_KEY, p.payoutAccount),
        amountCentavos: Number(p.amountCentavos),
      };
    },
  );

  r.post(
    '/payouts/:id/complete',
    { schema: { ...idRoute, body: completePayoutInputSchema } },
    async (req) => {
      try {
        return await app.db.$transaction(async (tx) => {
          const p = await completePayout(tx, req.params.id, req.body.reference);
          await audit(tx, req, 'complete', p);
          return toAdminPayout(p);
        });
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new AppError('CONFLICT', 'This reference already belongs to another payout');
        }
        throw err;
      }
    },
  );

  r.post(
    '/payouts/:id/fail',
    { schema: { ...idRoute, body: failPayoutInputSchema } },
    async (req) =>
      app.db.$transaction(async (tx) => {
        const p = await failPayout(tx, req.params.id, req.body.reason);
        await audit(tx, req, 'fail', p);
        return toAdminPayout(p);
      }),
  );
}
