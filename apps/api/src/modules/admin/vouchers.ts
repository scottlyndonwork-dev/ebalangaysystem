import {
  adminCreateVoucherInputSchema,
  adminVouchersQuerySchema,
  cursorPageSchema,
  idParamsSchema,
  updateVoucherInputSchema,
  voucherSchema,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import { AppError } from '../../lib/errors.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { cursorArgs, pageOf } from '../catalog/service.js';
import { createVoucher, toVoucher, updateVoucher } from '../vouchers/service.js';

const tags = ['admin-vouchers'];

/** Every voucher; new ones are paid by the platform. Mounted inside adminRoutes. */
export async function adminVoucherRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/vouchers',
    {
      schema: {
        tags,
        querystring: adminVouchersQuerySchema,
        response: { 200: cursorPageSchema(voucherSchema) },
      },
    },
    async (req) => {
      const { cursor, limit, isActive, merchantId, code } = req.query;
      const rows = await app.db.voucher.findMany({
        where: { isActive, merchantId, code },
        orderBy: { id: 'desc' },
        take: limit + 1,
        ...cursorArgs(cursor),
      });
      const page = pageOf(rows, limit);
      return { items: page.items.map(toVoucher), nextCursor: page.nextCursor };
    },
  );

  r.post(
    '/vouchers',
    { schema: { tags, body: adminCreateVoucherInputSchema, response: { 201: voucherSchema } } },
    async (req, reply) => {
      const { merchantId } = req.body;
      const v = await app.db.$transaction(async (tx) => {
        if (merchantId && !(await tx.merchant.count({ where: { id: merchantId } }))) {
          throw new AppError('NOT_FOUND', 'Store not found');
        }
        return createVoucher(tx, req, req.body, { funding: 'platform', merchantId });
      });
      return reply.status(201).send(toVoucher(v));
    },
  );

  /** Also how an admin stops a store's voucher. */
  r.patch(
    '/vouchers/:id',
    {
      schema: {
        tags,
        params: idParamsSchema,
        body: updateVoucherInputSchema,
        response: { 200: voucherSchema },
      },
    },
    async (req) =>
      toVoucher(await app.db.$transaction((tx) => updateVoucher(tx, req, req.params.id, req.body))),
  );
}
