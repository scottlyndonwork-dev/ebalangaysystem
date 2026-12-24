import {
  createDiscountInputSchema,
  cursorPageSchema,
  discountSchema,
  merchantDiscountsQuerySchema,
  updateDiscountInputSchema,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { withMerchantContext } from '../../db.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { authOf, requireMerchantPermission } from '../../plugins/auth.js';
import { cursorArgs, pageOf } from '../catalog/service.js';
import {
  createDiscount,
  discountStatusWhere,
  oneDiscount,
  presentDiscounts,
  stopDiscount,
  updateDiscount,
} from './service.js';

const tags = ['discounts'];
const merchantParams = z.object({ merchantId: z.uuid() });
const discountParams = merchantParams.extend({ discountId: z.uuid() });

/** /v1/merchants/:merchantId/discounts — the store's own price cuts. */
export async function merchantDiscountRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const preHandler = requireMerchantPermission('promos.manage');

  r.get(
    '/:merchantId/discounts',
    {
      schema: {
        tags,
        summary: 'Newest first, with sales so far',
        params: merchantParams,
        querystring: merchantDiscountsQuerySchema,
        response: { 200: cursorPageSchema(discountSchema) },
      },
      preHandler,
    },
    async (req) => {
      const { merchantId } = req.params;
      const { cursor, limit, status } = req.query;
      return withMerchantContext(app.db, merchantId, async (tx) => {
        const rows = await tx.discount.findMany({
          where: { merchantId, ...discountStatusWhere(status) },
          orderBy: { id: 'desc' },
          take: limit + 1,
          ...cursorArgs(cursor),
        });
        const page = pageOf(rows, limit);
        return { items: await presentDiscounts(tx, page.items), nextCursor: page.nextCursor };
      });
    },
  );

  r.post(
    '/:merchantId/discounts',
    {
      schema: {
        tags,
        params: merchantParams,
        body: createDiscountInputSchema,
        response: { 201: discountSchema },
      },
      preHandler,
    },
    async (req, reply) => {
      const { merchantId } = req.params;
      const d = await withMerchantContext(app.db, merchantId, async (tx) => {
        const row = await createDiscount(tx, req, {
          merchantId,
          input: req.body,
          userId: authOf(req).userId,
        });
        return oneDiscount(tx, merchantId, row.id);
      });
      return reply.status(201).send(d);
    },
  );

  r.patch(
    '/:merchantId/discounts/:discountId',
    {
      schema: {
        tags,
        summary: 'Before it starts anything can change; once live only the name and the end',
        params: discountParams,
        body: updateDiscountInputSchema,
        response: { 200: discountSchema },
      },
      preHandler,
    },
    async (req) => {
      const { merchantId, discountId } = req.params;
      return withMerchantContext(app.db, merchantId, async (tx) => {
        await updateDiscount(tx, req, { merchantId, id: discountId, input: req.body });
        return oneDiscount(tx, merchantId, discountId);
      });
    },
  );

  r.post(
    '/:merchantId/discounts/:discountId/end',
    {
      schema: {
        tags,
        summary: 'Ends a running discount now, or cancels one that has not started',
        params: discountParams,
        response: { 200: discountSchema },
      },
      preHandler,
    },
    async (req) => {
      const { merchantId, discountId } = req.params;
      return withMerchantContext(app.db, merchantId, async (tx) => {
        await stopDiscount(tx, req, { merchantId, id: discountId });
        return oneDiscount(tx, merchantId, discountId);
      });
    },
  );
}
