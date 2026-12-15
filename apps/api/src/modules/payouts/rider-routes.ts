import {
  createPayoutAccountInputSchema,
  cursorPageSchema,
  Headers,
  idParamsSchema,
  listWalletTransactionsQuerySchema,
  payoutAccountSchema,
  payoutAccountsSchema,
  payoutSchema,
  requestPayoutInputSchema,
  riderPayoutQuerySchema,
  riderWalletSchema,
  riderWalletTransactionSchema,
} from '@ebalangay/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { writeAudit } from '../../lib/audit.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { authOf, requireRole } from '../../plugins/auth.js';
import { riderOf } from '../dispatch/offers.js';
import { loadFinanceSettings } from '../ledger/settings.js';
import { idempotencyHeaders } from '../orders/routes.js';
import { toWalletTransaction } from '../wallet/service.js';
import {
  addAccount,
  listAccounts,
  type Payee,
  removeAccount,
  setDefaultAccount,
  toPayoutAccount,
} from './accounts.js';
import { requestCashout, riderWalletRow, riderWalletView } from './cashout.js';
import { cancelRiderPayout, toPayout } from './service.js';

const payeeOf = (riderId: string): Payee => ({ type: 'rider', id: riderId });

/** /v1/rider/{wallet,payout-accounts,payouts}: earnings and cashing them out. */
export async function riderPayoutRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ['rider-wallet'];
  const preHandler = requireRole('rider');
  const riderIdOf = async (req: FastifyRequest) => (await riderOf(app.db, authOf(req).userId)).id;

  r.get(
    '/wallet',
    { schema: { tags, response: { 200: riderWalletSchema } }, preHandler },
    async (req) => riderWalletView(app.db, await riderIdOf(req)),
  );

  r.get(
    '/wallet/transactions',
    {
      schema: {
        tags,
        querystring: listWalletTransactionsQuerySchema,
        response: { 200: cursorPageSchema(riderWalletTransactionSchema) },
      },
      preHandler,
    },
    async (req) => {
      const { cursor, limit } = req.query;
      const wallet = await riderWalletRow(app.db, await riderIdOf(req));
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

  r.get(
    '/payout-accounts',
    { schema: { tags, response: { 200: payoutAccountsSchema } }, preHandler },
    async (req) => {
      const riderId = await riderIdOf(req);
      const [rows, settings] = await Promise.all([
        listAccounts(app.db, payeeOf(riderId)),
        loadFinanceSettings(app.db),
      ]);
      return { items: rows.map((a) => toPayoutAccount(a, settings)) };
    },
  );

  r.post(
    '/payout-accounts',
    {
      schema: {
        tags,
        body: createPayoutAccountInputSchema,
        response: { 201: payoutAccountSchema },
      },
      preHandler,
    },
    async (req, reply) => {
      const { userId } = authOf(req);
      const riderId = await riderIdOf(req);
      const account = await app.db.$transaction(async (tx) => {
        const added = await addAccount(tx, {
          payee: payeeOf(riderId),
          notify: { userIds: [userId], app: 'rider', key: 'payoutAccountAdded' },
          input: req.body,
          encryptionKey: app.env.DATA_ENCRYPTION_KEY,
          hashKey: app.env.OTP_PEPPER,
        });
        await writeAudit(tx, req, {
          action: 'rider.payout_account.add',
          targetType: 'payout_account',
          targetId: added.id,
          metadata: { method: added.method, last4: added.accountLast4 },
        });
        return added;
      });
      return reply.code(201).send(toPayoutAccount(account, await loadFinanceSettings(app.db)));
    },
  );

  r.post(
    '/payout-accounts/:id/default',
    {
      schema: { tags, params: idParamsSchema, response: { 200: payoutAccountSchema } },
      preHandler,
    },
    async (req) => {
      const riderId = await riderIdOf(req);
      const account = await app.db.$transaction((tx) =>
        setDefaultAccount(tx, payeeOf(riderId), req.params.id),
      );
      return toPayoutAccount(account, await loadFinanceSettings(app.db));
    },
  );

  r.delete(
    '/payout-accounts/:id',
    { schema: { tags, params: idParamsSchema }, preHandler },
    async (req, reply) => {
      const riderId = await riderIdOf(req);
      await app.db.$transaction(async (tx) => {
        const removed = await removeAccount(tx, payeeOf(riderId), req.params.id);
        await writeAudit(tx, req, {
          action: 'rider.payout_account.remove',
          targetType: 'payout_account',
          targetId: removed.id,
          metadata: { method: removed.method, last4: removed.accountLast4 },
        });
      });
      return reply.code(204).send();
    },
  );

  r.get(
    '/payouts',
    {
      schema: {
        tags,
        querystring: riderPayoutQuerySchema,
        response: { 200: cursorPageSchema(payoutSchema) },
      },
      preHandler,
    },
    async (req) => {
      const { cursor, limit } = req.query;
      const rows = await app.db.payout.findMany({
        where: { riderId: await riderIdOf(req), ...(cursor ? { id: { lt: cursor } } : {}) },
        orderBy: { id: 'desc' },
        take: limit + 1,
      });
      const page = rows.slice(0, limit);
      return {
        items: page.map(toPayout),
        nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
      };
    },
  );

  r.post(
    '/payouts',
    {
      schema: {
        tags,
        headers: idempotencyHeaders,
        body: requestPayoutInputSchema,
        response: { 200: payoutSchema, 201: payoutSchema },
      },
      preHandler,
    },
    async (req, reply) => {
      const riderId = await riderIdOf(req);
      const { payout, created } = await app.db.$transaction((tx) =>
        requestCashout(tx, {
          riderId,
          input: req.body,
          idempotencyKey: req.headers[Headers.IDEMPOTENCY_KEY],
        }),
      );
      return reply.code(created ? 201 : 200).send(toPayout(payout));
    },
  );

  r.post(
    '/payouts/:id/cancel',
    { schema: { tags, params: idParamsSchema, response: { 200: payoutSchema } }, preHandler },
    async (req) => {
      const riderId = await riderIdOf(req);
      return toPayout(
        await app.db.$transaction((tx) => cancelRiderPayout(tx, riderId, req.params.id)),
      );
    },
  );
}
