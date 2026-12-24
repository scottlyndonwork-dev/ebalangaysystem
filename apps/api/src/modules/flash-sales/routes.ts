import {
  createStoreFlashSaleInputSchema,
  cursorPageSchema,
  flashSaleItemsInputSchema,
  flashSaleProductsQuerySchema,
  flashSaleSchema,
  idParamsSchema,
  merchantFlashSaleSchema,
  merchantFlashSalesQuerySchema,
  type ProductHit,
  publicFlashSalesQuerySchema,
  searchProductsResultSchema,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { withMerchantContext } from '../../db.js';
import { Prisma } from '../../generated/prisma/client.js';
import { writeAudit } from '../../lib/audit.js';
import { AppError } from '../../lib/errors.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { authOf, requireMerchantPermission } from '../../plugins/auth.js';
import { type ProductHitRow, toProductHits } from '../browse/search.js';
import {
  categoryIsLive,
  decodeKeyset,
  deliversTo,
  distanceTo,
  encodeKeyset,
  type Keyset,
  productConditions,
  scanPage,
  zoneAt,
} from '../browse/service.js';
import { cursorArgs, pageOf } from '../catalog/service.js';
import {
  loadMerchantSale,
  merchantSaleInclude,
  setSaleItems,
  statusWhere,
  stopSale,
  toFlashSale,
  presentMerchantSale,
  presentMerchantSales,
} from './service.js';

const tags = ['flash-sales'];

const merchantParams = z.object({ merchantId: z.uuid() });
const saleParams = merchantParams.extend({ saleId: z.uuid() });

/** /v1/flash-sales — platform sales for customers (public). */
export async function flashSaleRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/',
    {
      schema: {
        tags,
        querystring: publicFlashSalesQuerySchema,
        response: { 200: cursorPageSchema(flashSaleSchema) },
      },
    },
    async (req) => {
      const { cursor, limit, status } = req.query;
      const rows = await app.db.flashSaleEvent.findMany({
        where: { merchantId: null, ...statusWhere(status) },
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
        take: limit + 1,
        ...cursorArgs(cursor),
      });
      const page = pageOf(rows, limit);
      return { items: page.items.map((e) => toFlashSale(e)), nextCursor: page.nextCursor };
    },
  );

  r.get(
    '/:id/products',
    {
      schema: {
        tags,
        summary: 'Items in a sale from stores that deliver to the given point',
        params: idParamsSchema,
        querystring: flashSaleProductsQuerySchema,
        response: { 200: searchProductsResultSchema },
      },
    },
    async (req) => {
      const q = req.query;
      const now = new Date();
      const sale = await app.db.flashSaleEvent.findFirst({
        where: { id: req.params.id, status: { not: 'cancelled' } },
        select: { id: true },
      });
      if (!sale) throw new AppError('NOT_FOUND', 'Sale not found');
      const zoneId = await zoneAt(app.db, q.lat, q.lng);
      if (!zoneId) return { items: [], nextCursor: null, zoneId: null };
      const where = [
        deliversTo(zoneId, q.lat, q.lng),
        Prisma.sql`fm.event_id = ${sale.id}::uuid`,
        categoryIsLive,
        productConditions({}),
      ];
      // Biggest discount first.
      const page = await scanPage<ProductHitRow, ProductHit, Keyset>({
        start: decodeKeyset(q.cursor),
        limit: q.limit,
        fetch: (after, take) => app.db.$queryRaw<ProductHitRow[]>`
          SELECT * FROM (
            SELECT p.id, p.merchant_id, ${distanceTo(q.lat, q.lng)} AS distance_m,
              (-fm.discount_bps)::float8 AS sort_key
            FROM flash_sale_merchants fm
            JOIN merchants m ON m.id = fm.merchant_id
            JOIN products p ON p.merchant_id = fm.merchant_id AND p.id = ANY(fm.product_ids)
            LEFT JOIN categories c ON c.id = p.category_id
            WHERE ${Prisma.join(where, ' AND ')}
          ) s
          ${after ? Prisma.sql`WHERE (s.sort_key, s.id) > (${after.k}::float8, ${after.id}::uuid)` : Prisma.empty}
          ORDER BY s.sort_key, s.id LIMIT ${take}::int`,
        keyOf: (row) => ({ k: row.sort_key, id: row.id }),
        map: (rows) => toProductHits(app.db, app.redis, rows, { now, log: req.log }),
      });
      return {
        items: page.items,
        nextCursor: page.next ? encodeKeyset(page.next) : null,
        zoneId,
      };
    },
  );
}

/** /v1/merchants/:merchantId/flash-sales — the store's own sales and the platform's. */
export async function merchantFlashSaleRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const preHandler = requireMerchantPermission('promos.manage');

  r.get(
    '/:merchantId/flash-sales',
    {
      schema: {
        tags,
        params: merchantParams,
        querystring: merchantFlashSalesQuerySchema,
        response: { 200: cursorPageSchema(merchantFlashSaleSchema) },
      },
      preHandler,
    },
    async (req) => {
      const { merchantId } = req.params;
      const { cursor, limit, status, scope } = req.query;
      const mine = { merchants: { some: { merchantId } } };
      return withMerchantContext(app.db, merchantId, async (tx) => {
        const rows = await tx.flashSaleEvent.findMany({
          where: {
            AND: [
              statusWhere(status),
              scope === 'own'
                ? { merchantId }
                : scope === 'platform'
                  ? { merchantId: null }
                  : { OR: [{ merchantId }, { merchantId: null }] },
              // Old platform sales only matter to stores that took part.
              { OR: [{ merchantId }, { endsAt: { gt: new Date() } }, mine] },
            ],
          },
          orderBy: { id: 'desc' },
          take: limit + 1,
          ...cursorArgs(cursor),
          include: merchantSaleInclude(merchantId),
        });
        const page = pageOf(rows, limit);
        return {
          items: await presentMerchantSales(tx, merchantId, page.items),
          nextCursor: page.nextCursor,
        };
      });
    },
  );

  r.post(
    '/:merchantId/flash-sales',
    {
      schema: {
        tags,
        params: merchantParams,
        body: createStoreFlashSaleInputSchema,
        response: { 201: merchantFlashSaleSchema },
      },
      preHandler,
    },
    async (req, reply) => {
      const { merchantId } = req.params;
      const b = req.body;
      const now = new Date();
      if (Date.parse(b.endsAt) <= now.getTime()) {
        throw new AppError('VALIDATION_FAILED', 'The sale would already be over', {
          field: 'endsAt',
        });
      }
      const sale = await withMerchantContext(app.db, merchantId, async (tx) => {
        const e = await tx.flashSaleEvent.create({
          data: {
            merchantId,
            name: b.name,
            description: b.description,
            startsAt: new Date(b.startsAt),
            endsAt: new Date(b.endsAt),
            createdById: authOf(req).userId,
          },
        });
        await writeAudit(tx, req, {
          action: 'flash_sale.create',
          targetType: 'flash_sale',
          targetId: e.id,
          merchantId,
          metadata: { startsAt: b.startsAt, endsAt: b.endsAt },
        });
        // A sale may start at once, so the "before it starts" rule can't apply to its first items.
        const saved = await setSaleItems(tx, req, {
          merchantId,
          eventId: e.id,
          items: { productIds: b.productIds, discountBps: b.discountBps },
          now: new Date(e.startsAt.getTime() - 1),
        });
        return presentMerchantSale(tx, merchantId, saved);
      });
      return reply.status(201).send(sale);
    },
  );

  r.put(
    '/:merchantId/flash-sales/:saleId/items',
    {
      schema: {
        tags,
        summary: 'Join a platform sale, or change the items before it starts',
        params: saleParams,
        body: flashSaleItemsInputSchema,
        response: { 200: merchantFlashSaleSchema },
      },
      preHandler,
    },
    async (req) => {
      const { merchantId, saleId } = req.params;
      return withMerchantContext(app.db, merchantId, async (tx) =>
        presentMerchantSale(
          tx,
          merchantId,
          await setSaleItems(tx, req, { merchantId, eventId: saleId, items: req.body }),
        ),
      );
    },
  );

  /** Leave a platform sale. Always allowed: the store is the one paying for it. */
  r.delete(
    '/:merchantId/flash-sales/:saleId/items',
    {
      schema: { tags, params: saleParams, response: { 200: merchantFlashSaleSchema } },
      preHandler,
    },
    async (req) => {
      const { merchantId, saleId } = req.params;
      const sale = await withMerchantContext(app.db, merchantId, async (tx) => {
        const e = await loadMerchantSale(tx, merchantId, saleId);
        if (e.merchantId) throw new AppError('CONFLICT', 'This is your own sale: end it instead');
        const { count } = await tx.flashSaleMerchant.deleteMany({
          where: { eventId: saleId, merchantId },
        });
        if (count) {
          await writeAudit(tx, req, {
            action: 'flash_sale.leave',
            targetType: 'flash_sale',
            targetId: saleId,
            merchantId,
          });
        }
        return presentMerchantSale(tx, merchantId, await loadMerchantSale(tx, merchantId, saleId));
      });
      return sale;
    },
  );

  r.post(
    '/:merchantId/flash-sales/:saleId/end',
    {
      schema: { tags, params: saleParams, response: { 200: merchantFlashSaleSchema } },
      preHandler,
    },
    async (req) => {
      const { merchantId, saleId } = req.params;
      const sale = await withMerchantContext(app.db, merchantId, async (tx) => {
        await stopSale(tx, req, saleId, merchantId);
        return presentMerchantSale(tx, merchantId, await loadMerchantSale(tx, merchantId, saleId));
      });
      return sale;
    },
  );
}
