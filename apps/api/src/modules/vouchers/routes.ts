import {
  createVoucherInputSchema,
  cursorPageSchema,
  customerVoucherSchema,
  customerVouchersQuerySchema,
  listVouchersQuerySchema,
  merchantVoucherSchema,
  updateVoucherInputSchema,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { withMerchantContext } from '../../db.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { authOf, requireAuth, requireMerchantPermission } from '../../plugins/auth.js';
import { cursorArgs, pageOf } from '../catalog/service.js';
import {
  createVoucher,
  customerVouchers,
  presentMerchantVoucher,
  presentMerchantVouchers,
  updateVoucher,
} from './service.js';

const tags = ['vouchers'];
const merchantParams = z.object({ merchantId: z.uuid() });

/** /v1/vouchers — what the customer can use right now. */
export async function voucherRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  r.get(
    '/',
    {
      schema: {
        tags,
        querystring: customerVouchersQuerySchema,
        response: { 200: cursorPageSchema(customerVoucherSchema) },
      },
      preHandler: requireAuth,
    },
    async (req) => customerVouchers(app.db, authOf(req).userId, req.query),
  );
}

/** /v1/merchants/:merchantId/vouchers — the store's own vouchers, paid by the store. */
export async function merchantVoucherRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/:merchantId/vouchers',
    {
      schema: {
        tags,
        params: merchantParams,
        querystring: listVouchersQuerySchema,
        response: { 200: cursorPageSchema(merchantVoucherSchema) },
      },
      preHandler: requireMerchantPermission('promos.manage'),
    },
    async (req) => {
      const { merchantId } = req.params;
      const { cursor, limit, isActive } = req.query;
      return withMerchantContext(app.db, merchantId, async (tx) => {
        const rows = await tx.voucher.findMany({
          where: { merchantId, funding: 'merchant', isActive },
          orderBy: { id: 'desc' },
          take: limit + 1,
          ...cursorArgs(cursor),
        });
        const page = pageOf(rows, limit);
        return {
          items: await presentMerchantVouchers(tx, page.items),
          nextCursor: page.nextCursor,
        };
      });
    },
  );

  r.post(
    '/:merchantId/vouchers',
    {
      schema: {
        tags,
        params: merchantParams,
        body: createVoucherInputSchema,
        response: { 201: merchantVoucherSchema },
      },
      preHandler: requireMerchantPermission('promos.manage'),
    },
    async (req, reply) => {
      const { merchantId } = req.params;
      const v = await withMerchantContext(app.db, merchantId, async (tx) => {
        const row = await createVoucher(tx, req, req.body, { funding: 'merchant', merchantId });
        return presentMerchantVoucher(tx, row);
      });
      return reply.status(201).send(v);
    },
  );

  r.patch(
    '/:merchantId/vouchers/:voucherId',
    {
      schema: {
        tags,
        params: merchantParams.extend({ voucherId: z.uuid() }),
        body: updateVoucherInputSchema,
        response: { 200: merchantVoucherSchema },
      },
      preHandler: requireMerchantPermission('promos.manage'),
    },
    async (req) => {
      const { merchantId, voucherId } = req.params;
      return withMerchantContext(app.db, merchantId, async (tx) =>
        presentMerchantVoucher(
          tx,
          await updateVoucher(tx, req, voucherId, req.body, { merchantId, funding: 'merchant' }),
        ),
      );
    },
  );
}
