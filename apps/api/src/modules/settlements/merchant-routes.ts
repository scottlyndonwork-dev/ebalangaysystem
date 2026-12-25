import {
  adSpendQuerySchema,
  adSpendSchema,
  createMerchantPayoutAccountInputSchema,
  cursorPageSchema,
  invoicePdfSchema,
  listWalletTransactionsQuerySchema,
  merchantBalanceSchema,
  merchantBillingSchema,
  merchantInvoiceQuerySchema,
  merchantInvoiceSchema,
  merchantSettlementQuerySchema,
  merchantSettlementSchema,
  merchantTransactionSchema,
  type PayoutAccount,
  payoutAccountChangeInputSchema,
  payoutAccountSchema,
  payoutAccountsSchema,
  settlementItemQuerySchema,
  settlementItemSchema,
  type SettlementItemType,
  settlementStatementSchema,
} from '@ebalangay/shared';
import type { FastifyInstance, FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';
import { z } from 'zod';
import { type Tx, withMerchantContext } from '../../db.js';
import type { PayoutAccount as PayoutAccountRow } from '../../generated/prisma/client.js';
import { writeAudit } from '../../lib/audit.js';
import { AppError } from '../../lib/errors.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { authOf, merchantAccessOf, requireMerchantPermission } from '../../plugins/auth.js';
import { authService } from '../auth/service.js';
import { merchantBilling, toMerchantInvoice } from '../merchants/billing.js';
import { invoiceLink } from '../merchants/invoice-pdf.js';
import { pageOf } from '../catalog/service.js';
import { loadFinanceSettings } from '../ledger/settings.js';
import {
  addAccount,
  listAccounts,
  type Payee,
  removeAccount,
  setDefaultAccount,
  toPayoutAccount,
} from '../payouts/accounts.js';
import { financeStaffUserIds } from '../payouts/service.js';
import { toWalletTransaction } from '../wallet/service.js';
import {
  latestPayout,
  merchantBalanceView,
  merchantWalletRow,
  settlementBreakdowns,
  toMerchantSettlement,
} from './service.js';
import { adSpend } from './ad-spend.js';
import { statementLink } from './statement.js';

const tags = ['merchant-finance'];
const params = z.object({ merchantId: z.uuid() });
const accountParams = params.extend({ accountId: z.uuid() });
const settlementParams = params.extend({ settlementId: z.uuid() });
const invoiceParams = params.extend({ invoiceId: z.uuid() });

const payeeOf = (merchantId: string): Payee => ({ type: 'merchant', id: merchantId });

/** Redirecting a store's money is the owner's call, whatever permissions staff were given. */
const ownerOnly: preHandlerAsyncHookHandler = async (req) => {
  if (!merchantAccessOf(req).isOwner) {
    throw new AppError('FORBIDDEN', 'Only the owner can change payout accounts');
  }
};

/** Before its first approval a store cannot be paid, so the application flow needs no code. */
const NOT_YET_APPROVED = ['draft', 'pending_review', 'rejected'];

const auditAccount = (
  tx: Tx,
  req: FastifyRequest,
  action: string,
  merchantId: string,
  a: PayoutAccountRow,
) =>
  writeAudit(tx, req, {
    action: `merchant.payout_account.${action}`,
    targetType: 'payout_account',
    targetId: a.id,
    merchantId,
    metadata: { method: a.method, last4: a.accountLast4 },
  });

/** /v1/merchants/:merchantId/{balance,transactions,payout-accounts,settlements,billing,invoices}. */
export async function merchantSettlementRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const canView = requireMerchantPermission('finance.view');
  const inStore = <T>(merchantId: string, fn: (tx: Tx) => Promise<T>) =>
    withMerchantContext(app.db, merchantId, fn);
  const auth = authService(app);
  const confirmPayoutChange = async (
    req: FastifyRequest,
    merchantId: string,
    code: string | undefined,
  ) => {
    const { status } = await inStore(merchantId, (tx) =>
      tx.merchant.findUniqueOrThrow({ where: { id: merchantId }, select: { status: true } }),
    );
    if (!NOT_YET_APPROVED.includes(status)) await auth.confirmTotp(authOf(req).userId, code);
  };

  r.get(
    '/:merchantId/balance',
    { schema: { tags, params, response: { 200: merchantBalanceSchema } }, preHandler: canView },
    async (req) =>
      inStore(req.params.merchantId, (tx) => merchantBalanceView(tx, req.params.merchantId)),
  );

  r.get(
    '/:merchantId/transactions',
    {
      schema: {
        tags,
        params,
        querystring: listWalletTransactionsQuerySchema,
        response: { 200: cursorPageSchema(merchantTransactionSchema) },
      },
      preHandler: canView,
    },
    async (req) => {
      const { cursor, limit } = req.query;
      return inStore(req.params.merchantId, async (tx) => {
        const wallet = await merchantWalletRow(tx, req.params.merchantId);
        if (!wallet) return { items: [], nextCursor: null };
        const rows = await tx.walletTransaction.findMany({
          where: { walletId: wallet.id, ...(cursor ? { id: { lt: cursor } } : {}) },
          orderBy: { id: 'desc' },
          take: limit + 1,
        });
        const { items, nextCursor } = pageOf(rows, limit);
        return { items: items.map(toWalletTransaction), nextCursor };
      });
    },
  );

  // ------------------------------------------------------------ payout accounts
  r.get(
    '/:merchantId/payout-accounts',
    { schema: { tags, params, response: { 200: payoutAccountsSchema } }, preHandler: canView },
    async (req) =>
      inStore(req.params.merchantId, async (tx) => {
        const settings = await loadFinanceSettings(tx);
        const rows = await listAccounts(tx, payeeOf(req.params.merchantId));
        return { items: rows.map((a) => toPayoutAccount(a, settings)) };
      }),
  );

  r.post(
    '/:merchantId/payout-accounts',
    {
      schema: {
        tags,
        params,
        body: createMerchantPayoutAccountInputSchema,
        response: { 201: payoutAccountSchema },
      },
      preHandler: [canView, ownerOnly],
    },
    async (req, reply) => {
      const { merchantId } = req.params;
      const { totpCode, ...input } = req.body;
      await confirmPayoutChange(req, merchantId, totpCode);
      const account = await inStore(merchantId, async (tx): Promise<PayoutAccount> => {
        const { name } = await tx.merchant.findUniqueOrThrow({
          where: { id: merchantId },
          select: { name: true },
        });
        const added = await addAccount(tx, {
          payee: payeeOf(merchantId),
          notify: {
            userIds: await financeStaffUserIds(tx, merchantId),
            app: 'merchant',
            key: 'storePayoutAccountAdded',
            params: { store: name },
          },
          input,
          encryptionKey: app.env.DATA_ENCRYPTION_KEY,
          hashKey: app.env.OTP_PEPPER,
        });
        await auditAccount(tx, req, 'add', merchantId, added);
        return toPayoutAccount(added, await loadFinanceSettings(tx));
      });
      return reply.code(201).send(account);
    },
  );

  r.post(
    '/:merchantId/payout-accounts/:accountId/default',
    {
      schema: {
        tags,
        params: accountParams,
        body: payoutAccountChangeInputSchema.optional(),
        response: { 200: payoutAccountSchema },
      },
      preHandler: [canView, ownerOnly],
    },
    async (req) => {
      const { merchantId, accountId } = req.params;
      await confirmPayoutChange(req, merchantId, req.body?.totpCode);
      return inStore(merchantId, async (tx) => {
        const account = await setDefaultAccount(tx, payeeOf(merchantId), accountId);
        await auditAccount(tx, req, 'default', merchantId, account);
        return toPayoutAccount(account, await loadFinanceSettings(tx));
      });
    },
  );

  r.delete(
    '/:merchantId/payout-accounts/:accountId',
    {
      schema: { tags, params: accountParams, body: payoutAccountChangeInputSchema.optional() },
      preHandler: [canView, ownerOnly],
    },
    async (req, reply) => {
      const { merchantId, accountId } = req.params;
      await confirmPayoutChange(req, merchantId, req.body?.totpCode);
      await inStore(merchantId, async (tx) => {
        const removed = await removeAccount(tx, payeeOf(merchantId), accountId);
        await auditAccount(tx, req, 'remove', merchantId, removed);
      });
      return reply.code(204).send();
    },
  );

  // ------------------------------------------------------------ ad spend
  r.get(
    '/:merchantId/ad-spend',
    {
      schema: { tags, params, querystring: adSpendQuerySchema, response: { 200: adSpendSchema } },
      preHandler: canView,
    },
    async (req) =>
      inStore(req.params.merchantId, (tx) => adSpend(tx, req.params.merchantId, req.query)),
  );

  // ------------------------------------------------------------ plan billing
  r.get(
    '/:merchantId/billing',
    { schema: { tags, params, response: { 200: merchantBillingSchema } }, preHandler: canView },
    async (req) =>
      inStore(req.params.merchantId, (tx) => merchantBilling(tx, req.params.merchantId)),
  );

  r.get(
    '/:merchantId/invoices',
    {
      schema: {
        tags,
        params,
        querystring: merchantInvoiceQuerySchema,
        response: { 200: cursorPageSchema(merchantInvoiceSchema) },
      },
      preHandler: canView,
    },
    async (req) => {
      const { merchantId } = req.params;
      const { cursor, limit, status } = req.query;
      return inStore(merchantId, async (tx) => {
        const rows = await tx.invoice.findMany({
          where: {
            merchantId,
            ...(status ? { status } : {}),
            ...(cursor ? { id: { lt: cursor } } : {}),
          },
          orderBy: { id: 'desc' },
          take: limit + 1,
          include: { subscription: { select: { plan: true } } },
        });
        const { items, nextCursor } = pageOf(rows, limit);
        return { items: items.map(toMerchantInvoice), nextCursor };
      });
    },
  );

  r.get(
    '/:merchantId/invoices/:invoiceId/pdf',
    {
      schema: { tags, params: invoiceParams, response: { 200: invoicePdfSchema } },
      preHandler: canView,
    },
    async (req) => {
      const { merchantId, invoiceId } = req.params;
      return invoiceLink(app.storage, (fn) => inStore(merchantId, fn), merchantId, invoiceId);
    },
  );

  // ------------------------------------------------------------ settlements
  r.get(
    '/:merchantId/settlements',
    {
      schema: {
        tags,
        params,
        querystring: merchantSettlementQuerySchema,
        response: { 200: cursorPageSchema(merchantSettlementSchema) },
      },
      preHandler: canView,
    },
    async (req) => {
      const { merchantId } = req.params;
      const { cursor, limit, status } = req.query;
      return inStore(merchantId, async (tx) => {
        const rows = await tx.settlement.findMany({
          where: {
            merchantId,
            ...(status ? { status } : {}),
            ...(cursor ? { id: { lt: cursor } } : {}),
          },
          orderBy: { id: 'desc' },
          take: limit + 1,
          include: latestPayout,
        });
        const { items, nextCursor } = pageOf(rows, limit);
        const parts = await settlementBreakdowns(
          tx,
          items.map((s) => s.id),
        );
        return { items: items.map((s) => toMerchantSettlement(s, parts.get(s.id))), nextCursor };
      });
    },
  );

  const ownSettlement = async (tx: Tx, p: z.infer<typeof settlementParams>) => {
    const s = await tx.settlement.findFirst({
      where: { id: p.settlementId, merchantId: p.merchantId },
      include: latestPayout,
    });
    if (!s) throw new AppError('NOT_FOUND', 'Settlement not found');
    return s;
  };

  r.get(
    '/:merchantId/settlements/:settlementId',
    {
      schema: { tags, params: settlementParams, response: { 200: merchantSettlementSchema } },
      preHandler: canView,
    },
    async (req) =>
      inStore(req.params.merchantId, async (tx) => {
        const s = await ownSettlement(tx, req.params);
        const parts = await settlementBreakdowns(tx, [s.id]);
        return toMerchantSettlement(s, parts.get(s.id));
      }),
  );

  r.get(
    '/:merchantId/settlements/:settlementId/items',
    {
      schema: {
        tags,
        params: settlementParams,
        querystring: settlementItemQuerySchema,
        response: { 200: cursorPageSchema(settlementItemSchema) },
      },
      preHandler: canView,
    },
    async (req) => {
      const { cursor, limit } = req.query;
      const rows = await inStore(req.params.merchantId, async (tx) => {
        const { id } = await ownSettlement(tx, req.params);
        return tx.settlementItem.findMany({
          where: { settlementId: id, ...(cursor ? { id: { gt: cursor } } : {}) },
          orderBy: { id: 'asc' },
          take: limit + 1,
          include: { order: { select: { code: true } } },
        });
      });
      const { items, nextCursor } = pageOf(rows, limit);
      return {
        items: items.map((i) => ({
          id: i.id,
          orderId: i.orderId,
          orderCode: i.order?.code ?? null,
          type: i.type as SettlementItemType,
          amountCentavos: Number(i.amountCentavos),
          description: i.description,
        })),
        nextCursor,
      };
    },
  );

  r.get(
    '/:merchantId/settlements/:settlementId/statement',
    {
      schema: { tags, params: settlementParams, response: { 200: settlementStatementSchema } },
      preHandler: canView,
    },
    async (req) => {
      const { merchantId } = req.params;
      const { id } = await inStore(merchantId, (tx) => ownSettlement(tx, req.params));
      return statementLink(app.storage, (fn) => inStore(merchantId, fn), id);
    },
  );
}
