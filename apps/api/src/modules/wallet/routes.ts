import {
  cursorPageSchema,
  listWalletTransactionsQuerySchema,
  walletSchema,
  walletTransactionSchema,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { authOf, requireAuth } from '../../plugins/auth.js';
import { customerWallet, toWalletTransaction, walletView } from './service.js';

const tags = ['wallet'];

/** /v1/me/wallet — the caller's own customer wallet (read only; money moves through orders). */
export async function walletRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/',
    { schema: { tags, response: { 200: walletSchema } }, preHandler: requireAuth },
    async (req) => walletView(app.db, authOf(req).userId),
  );

  r.get(
    '/transactions',
    {
      schema: {
        tags,
        querystring: listWalletTransactionsQuerySchema,
        response: { 200: cursorPageSchema(walletTransactionSchema) },
      },
      preHandler: requireAuth,
    },
    async (req) => {
      const { cursor, limit } = req.query;
      const wallet = await customerWallet(app.db, authOf(req).userId);
      if (!wallet) return { items: [], nextCursor: null };
      const rows = await app.db.walletTransaction.findMany({
        where: { walletId: wallet.id, ...(cursor ? { id: { lt: cursor } } : {}) },
        orderBy: { id: 'desc' },
        take: limit + 1,
      });
      const page = rows.slice(0, limit);
      return {
        items: page.map(toWalletTransaction),
        nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
      };
    },
  );
}
