import {
  adminFlashSalesQuerySchema,
  createFlashSaleInputSchema,
  cursorPageSchema,
  flashSaleSchema,
  flashSaleStoreSchema,
  idParamsSchema,
  uuidCursorQuerySchema,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import { writeAudit } from '../../lib/audit.js';
import { AppError } from '../../lib/errors.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { authOf } from '../../plugins/auth.js';
import { cursorArgs, pageOf } from '../catalog/service.js';
import { statusWhere, stopSale, toFlashSale } from '../flash-sales/service.js';

const tags = ['admin-flash-sales'];

/** Platform sales that stores join. Mounted inside adminRoutes; changes are audit-logged. */
export async function adminFlashSaleRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/flash-sales',
    {
      schema: {
        tags,
        querystring: adminFlashSalesQuerySchema,
        response: { 200: cursorPageSchema(flashSaleSchema) },
      },
    },
    async (req) => {
      const { cursor, limit, status, merchantId } = req.query;
      const rows = await app.db.flashSaleEvent.findMany({
        where: { merchantId: merchantId ?? null, ...statusWhere(status) },
        orderBy: { id: 'desc' },
        take: limit + 1,
        ...cursorArgs(cursor),
      });
      const page = pageOf(rows, limit);
      return { items: page.items.map((e) => toFlashSale(e)), nextCursor: page.nextCursor };
    },
  );

  r.post(
    '/flash-sales',
    { schema: { tags, body: createFlashSaleInputSchema, response: { 201: flashSaleSchema } } },
    async (req, reply) => {
      const b = req.body;
      if (Date.parse(b.joinBy ?? b.startsAt) <= Date.now()) {
        throw new AppError('VALIDATION_FAILED', 'Stores need time to join before it starts', {
          field: b.joinBy ? 'joinBy' : 'startsAt',
        });
      }
      const sale = await app.db.$transaction(async (tx) => {
        const e = await tx.flashSaleEvent.create({
          data: {
            name: b.name,
            description: b.description,
            startsAt: new Date(b.startsAt),
            endsAt: new Date(b.endsAt),
            joinBy: b.joinBy ? new Date(b.joinBy) : null,
            minDiscountBps: b.minDiscountBps,
            createdById: authOf(req).userId,
          },
        });
        await writeAudit(tx, req, {
          action: 'flash_sale.create',
          targetType: 'flash_sale',
          targetId: e.id,
          metadata: { startsAt: b.startsAt, endsAt: b.endsAt, minDiscountBps: b.minDiscountBps },
        });
        return e;
      });
      return reply.status(201).send(toFlashSale(sale));
    },
  );

  /** Ends a live sale now or cancels an upcoming one; also works on a store's own sale. */
  r.post(
    '/flash-sales/:id/stop',
    { schema: { tags, params: idParamsSchema, response: { 200: flashSaleSchema } } },
    async (req) => {
      const { id } = req.params;
      const sale = await app.db.$transaction(async (tx) => {
        await stopSale(tx, req, id, null);
        return tx.flashSaleEvent.findUniqueOrThrow({ where: { id } });
      });
      return toFlashSale(sale);
    },
  );

  /** Cursor = merchant id. */
  r.get(
    '/flash-sales/:id/stores',
    {
      schema: {
        tags,
        params: idParamsSchema,
        querystring: uuidCursorQuerySchema,
        response: { 200: cursorPageSchema(flashSaleStoreSchema) },
      },
    },
    async (req) => {
      const { cursor, limit } = req.query;
      const rows = await app.db.flashSaleMerchant.findMany({
        where: {
          eventId: req.params.id,
          ...(cursor ? { merchantId: { gt: cursor } } : {}),
        },
        orderBy: { merchantId: 'asc' },
        take: limit + 1,
        include: { merchant: { select: { name: true } } },
      });
      const page = rows.slice(0, limit);
      return {
        items: page.map((m) => ({
          merchantId: m.merchantId,
          name: m.merchant.name,
          productIds: m.productIds,
          discountBps: m.discountBps,
          joinedAt: m.createdAt.toISOString(),
        })),
        nextCursor: rows.length > limit ? (page.at(-1)?.merchantId ?? null) : null,
      };
    },
  );
}
