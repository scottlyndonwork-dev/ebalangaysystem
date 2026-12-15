import {
  cursorPageSchema,
  idParamsSchema,
  listSettlementsQuerySchema,
  settlementSchema,
  settlementStatementSchema,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import { writeAudit } from '../../lib/audit.js';
import { AppError } from '../../lib/errors.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { pageOf } from '../catalog/service.js';
import { latestPayout, retrySettlement, toSettlement } from '../settlements/service.js';
import { statementLink } from '../settlements/statement.js';

const tags = ['admin-settlements'];

/** Settlements are made by the hourly job and sent through the payout queue (admin/payouts). */
export async function adminSettlementRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/settlements',
    {
      schema: {
        tags,
        querystring: listSettlementsQuerySchema,
        response: { 200: cursorPageSchema(settlementSchema) },
      },
    },
    async (req) => {
      const { cursor, limit, status, payeeType, payeeId } = req.query;
      const rows = await app.db.settlement.findMany({
        where: {
          ...(status ? { status } : {}),
          ...(payeeType ? { payeeType } : {}),
          ...(payeeId ? { OR: [{ merchantId: payeeId }, { riderId: payeeId }] } : {}),
          ...(cursor ? { id: { lt: cursor } } : {}),
        },
        orderBy: { id: 'desc' },
        take: limit + 1,
        include: latestPayout,
      });
      const { items, nextCursor } = pageOf(rows, limit);
      return { items: items.map(toSettlement), nextCursor };
    },
  );

  const idRoute = { tags, params: idParamsSchema, response: { 200: settlementSchema } };

  r.get('/settlements/:id', { schema: idRoute }, async (req) => {
    const s = await app.db.settlement.findUnique({
      where: { id: req.params.id },
      include: latestPayout,
    });
    if (!s) throw new AppError('NOT_FOUND', 'Settlement not found');
    return toSettlement(s);
  });

  r.get(
    '/settlements/:id/statement',
    { schema: { tags, params: idParamsSchema, response: { 200: settlementStatementSchema } } },
    async (req) => {
      const link = await statementLink(app.storage, (fn) => app.db.$transaction(fn), req.params.id);
      await writeAudit(app.db, req, {
        action: 'settlement.statement.view',
        targetType: 'settlement',
        targetId: req.params.id,
      });
      return link;
    },
  );

  /** Pays again after a failed payout, to the store's current default account. */
  r.post('/settlements/:id/retry', { schema: idRoute }, async (req) =>
    app.db.$transaction(async (tx) => {
      await retrySettlement(tx, req.params.id);
      const s = await tx.settlement.findUniqueOrThrow({
        where: { id: req.params.id },
        include: latestPayout,
      });
      await writeAudit(tx, req, {
        action: 'settlement.retry',
        targetType: 'settlement',
        targetId: s.id,
        ...(s.merchantId ? { merchantId: s.merchantId } : {}),
        metadata: {
          payoutId: s.payouts[0]?.id ?? null,
          amountCentavos: Number(s.netPayableCentavos),
        },
      });
      return toSettlement(s);
    }),
  );
}
