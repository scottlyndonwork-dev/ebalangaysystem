import {
  createCategoryInputSchema,
  createMenuScheduleInputSchema,
  cursorPageQuerySchema,
  cursorPageSchema,
  isOpenAt,
  isVisibleOnMenu,
  manilaWeekTime,
  menuPreviewQuerySchema,
  menuPreviewSchema,
  menuScheduleSchema,
  menuWindowResultSchema,
  productCategorySchema,
  reorderInputSchema,
  saveMenuWindowInputSchema,
  updateCategoryInputSchema,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { type Tx, withMerchantContext } from '../../db.js';
import { AppError } from '../../lib/errors.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { requireMerchantPermission } from '../../plugins/auth.js';
import { loadSchedules, onSaleWhere, scanPage } from '../browse/service.js';
import { catalogChanged } from './events.js';
import { reorder } from './products.js';
import { cursorArgs, pageOf } from './service.js';
import { invalidateMenuCache } from './menu-cache.js';

const tags = ['catalog'];
const params = z.object({ merchantId: z.uuid() });
const categoryParams = params.extend({ categoryId: z.uuid() });
const scheduleParams = params.extend({ scheduleId: z.uuid() });

const categoryInclude = {
  _count: { select: { products: { where: { deletedAt: null, archivedAt: null } } } },
} as const;

type CategoryRow = {
  id: string;
  merchantId: string;
  parentId: string | null;
  name: string;
  sortOrder: number;
  isActive: boolean;
  _count: { products: number };
};

const toCategory = (c: CategoryRow) => ({
  id: c.id,
  merchantId: c.merchantId,
  parentId: c.parentId,
  name: c.name,
  sortOrder: c.sortOrder,
  isActive: c.isActive,
  productCount: c._count.products,
});

type ScheduleRow = {
  id: string;
  name: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  productIds: string[];
  categoryIds: string[];
  isActive: boolean;
};

async function toSchedules(tx: Tx, merchantId: string, rows: readonly ScheduleRow[]) {
  const ids = [...new Set(rows.flatMap((s) => s.productIds))];
  const products = ids.length
    ? await tx.product.findMany({
        where: { merchantId, deletedAt: null, id: { in: ids } },
        select: { id: true, name: true },
      })
    : [];
  const byId = new Map(products.map((p) => [p.id, p]));
  return rows.map((s) => ({
    id: s.id,
    name: s.name,
    dayOfWeek: s.dayOfWeek,
    startTime: s.startTime,
    endTime: s.endTime,
    productIds: s.productIds,
    categoryIds: s.categoryIds,
    products: s.productIds.flatMap((id) => byId.get(id) ?? []),
    isActive: s.isActive,
  }));
}

async function toSchedule(tx: Tx, merchantId: string, row: ScheduleRow) {
  const [schedule] = await toSchedules(tx, merchantId, [row]);
  if (!schedule) throw new Error('unreachable');
  return schedule;
}

/** Subcategories are one level deep. */
async function assertParent(
  tx: Tx,
  merchantId: string,
  parentId: string | null | undefined,
  categoryId?: string,
) {
  if (!parentId) return;
  const fail = (message: string) =>
    new AppError('VALIDATION_FAILED', message, { field: 'parentId' });
  if (parentId === categoryId) throw fail('A category cannot be inside itself');
  const parent = await tx.category.findFirst({
    where: { id: parentId, merchantId },
    select: { parentId: true },
  });
  if (!parent) throw fail('Unknown category');
  if (parent.parentId) throw fail('A subcategory cannot have subcategories');
  if (categoryId && (await tx.category.count({ where: { parentId: categoryId } }))) {
    throw fail('Move its subcategories out first');
  }
}

async function assertOwnIds(
  tx: Tx,
  merchantId: string,
  productIds: string[],
  categoryIds: string[],
) {
  const products = new Set(productIds);
  const categories = new Set(categoryIds);
  const [p, c] = await Promise.all([
    tx.product.count({ where: { merchantId, deletedAt: null, id: { in: [...products] } } }),
    tx.category.count({ where: { merchantId, id: { in: [...categories] } } }),
  ]);
  if (p !== products.size) throw new AppError('VALIDATION_FAILED', 'Unknown product in schedule');
  if (c !== categories.size)
    throw new AppError('VALIDATION_FAILED', 'Unknown category in schedule');
}

export async function categoryRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  // ------------------------------------------------------------ categories
  r.get(
    '/:merchantId/categories',
    {
      schema: {
        tags,
        params,
        querystring: cursorPageQuerySchema,
        response: { 200: cursorPageSchema(productCategorySchema) },
      },
      preHandler: requireMerchantPermission(),
    },
    async (req) => {
      const { merchantId } = req.params;
      const { cursor, limit } = req.query;
      return withMerchantContext(app.db, merchantId, async (tx) => {
        const rows = await tx.category.findMany({
          where: { merchantId },
          include: categoryInclude,
          orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
          take: limit + 1,
          ...cursorArgs(cursor),
        });
        const page = pageOf(rows, limit);
        return { items: page.items.map(toCategory), nextCursor: page.nextCursor };
      });
    },
  );

  r.post(
    '/:merchantId/categories',
    {
      schema: {
        tags,
        params,
        body: createCategoryInputSchema,
        response: { 201: productCategorySchema },
      },
      preHandler: requireMerchantPermission('catalog.edit'),
    },
    async (req, reply) => {
      const { merchantId } = req.params;
      const category = await withMerchantContext(app.db, merchantId, async (tx) => {
        await assertParent(tx, merchantId, req.body.parentId);
        let { sortOrder } = req.body;
        if (sortOrder === undefined) {
          const last = await tx.category.aggregate({
            where: { merchantId },
            _max: { sortOrder: true },
          });
          sortOrder = (last._max.sortOrder ?? -1) + 1;
        }
        const c = await tx.category.create({
          data: { ...req.body, sortOrder, merchantId },
          include: categoryInclude,
        });
        await catalogChanged(tx, merchantId);
        return toCategory(c);
      });
      return reply.status(201).send(category);
    },
  );

  r.patch(
    '/:merchantId/categories/:categoryId',
    {
      schema: {
        tags,
        params: categoryParams,
        body: updateCategoryInputSchema,
        response: { 200: productCategorySchema },
      },
      preHandler: requireMerchantPermission('catalog.edit'),
    },
    async (req) => {
      const { merchantId, categoryId } = req.params;
      const updated = await withMerchantContext(app.db, merchantId, async (tx) => {
        await assertParent(tx, merchantId, req.body.parentId, categoryId);
        const { count } = await tx.category.updateMany({
          where: { id: categoryId, merchantId },
          data: req.body,
        });
        if (count === 0) throw new AppError('NOT_FOUND', 'Category not found');
        await catalogChanged(tx, merchantId);
        const c = await tx.category.findUniqueOrThrow({
          where: { id: categoryId },
          include: categoryInclude,
        });
        return toCategory(c);
      });
      // Schedules on a parent cover its subcategories.
      if (req.body.parentId !== undefined)
        await invalidateMenuCache(app.redis, merchantId, req.log);
      return updated;
    },
  );

  /** Products in the category stay, uncategorised; its subcategories move to the top level. */
  r.delete(
    '/:merchantId/categories/:categoryId',
    {
      schema: { tags, params: categoryParams, response: { 204: z.null() } },
      preHandler: requireMerchantPermission('catalog.edit'),
    },
    async (req, reply) => {
      const { merchantId, categoryId } = req.params;
      await withMerchantContext(app.db, merchantId, async (tx) => {
        const { count } = await tx.category.deleteMany({ where: { id: categoryId, merchantId } });
        if (count === 0) throw new AppError('NOT_FOUND', 'Category not found');
        await catalogChanged(tx, merchantId);
        // A schedule with nothing left in it would mean "the whole menu": turn it off instead.
        await tx.$executeRaw`
          UPDATE menu_schedules SET category_ids = array_remove(category_ids, ${categoryId}::uuid),
            is_active = is_active
              AND (cardinality(category_ids) > 1 OR cardinality(product_ids) > 0)
          WHERE merchant_id = ${merchantId}::uuid AND ${categoryId}::uuid = ANY(category_ids)`;
      });
      await invalidateMenuCache(app.redis, merchantId, req.log);
      return reply.status(204).send(null);
    },
  );

  r.put(
    '/:merchantId/categories/order',
    {
      schema: { tags, params, body: reorderInputSchema, response: { 204: z.null() } },
      preHandler: requireMerchantPermission('catalog.edit'),
    },
    async (req, reply) => {
      const { merchantId } = req.params;
      await withMerchantContext(app.db, merchantId, async (tx) => {
        await reorder(tx, 'category', merchantId, req.body.ids);
        await catalogChanged(tx, merchantId);
      });
      return reply.status(204).send(null);
    },
  );

  // ------------------------------------------------------------ menu schedules
  r.get(
    '/:merchantId/menu-schedules',
    {
      schema: {
        tags,
        params,
        querystring: cursorPageQuerySchema,
        response: { 200: cursorPageSchema(menuScheduleSchema) },
      },
      preHandler: requireMerchantPermission(),
    },
    async (req) => {
      const { merchantId } = req.params;
      const { cursor, limit } = req.query;
      return withMerchantContext(app.db, merchantId, async (tx) => {
        const rows = await tx.menuSchedule.findMany({
          where: { merchantId },
          orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }, { id: 'asc' }],
          take: limit + 1,
          ...cursorArgs(cursor),
        });
        const page = pageOf(rows, limit);
        return {
          items: await toSchedules(tx, merchantId, page.items),
          nextCursor: page.nextCursor,
        };
      });
    },
  );

  r.post(
    '/:merchantId/menu-schedules',
    {
      schema: {
        tags,
        params,
        body: createMenuScheduleInputSchema,
        response: { 201: menuScheduleSchema },
      },
      preHandler: requireMerchantPermission('catalog.edit'),
    },
    async (req, reply) => {
      const { merchantId } = req.params;
      const body = req.body;
      const s = await withMerchantContext(app.db, merchantId, async (tx) => {
        await assertOwnIds(tx, merchantId, body.productIds, body.categoryIds);
        await catalogChanged(tx, merchantId);
        const row = await tx.menuSchedule.create({
          data: {
            ...body,
            productIds: [...new Set(body.productIds)],
            categoryIds: [...new Set(body.categoryIds)],
            merchantId,
          },
        });
        return toSchedule(tx, merchantId, row);
      });
      await invalidateMenuCache(app.redis, merchantId, req.log);
      return reply.status(201).send(s);
    },
  );

  /** One window over several days: replaces, adds or removes its schedules together. */
  r.put(
    '/:merchantId/menu-schedules/window',
    {
      schema: {
        tags,
        params,
        body: saveMenuWindowInputSchema,
        response: { 200: menuWindowResultSchema },
      },
      preHandler: requireMerchantPermission('catalog.edit'),
    },
    async (req) => {
      const { merchantId } = req.params;
      const { window } = req.body;
      const replaces = [...new Set(req.body.replaces)];
      const items = await withMerchantContext(app.db, merchantId, async (tx) => {
        const { count } = await tx.menuSchedule.deleteMany({
          where: { merchantId, id: { in: replaces } },
        });
        // Saved by someone else in the meantime: going on would leave the window there twice.
        if (count !== replaces.length) throw new AppError('CONFLICT', 'Menu schedule has changed');
        await catalogChanged(tx, merchantId);
        if (!window) return [];
        const { days, ...fields } = window;
        await assertOwnIds(tx, merchantId, fields.productIds, fields.categoryIds);
        const rows = await tx.menuSchedule.createManyAndReturn({
          data: days.map((dayOfWeek) => ({
            ...fields,
            productIds: [...new Set(fields.productIds)],
            categoryIds: [...new Set(fields.categoryIds)],
            dayOfWeek,
            merchantId,
          })),
        });
        return toSchedules(tx, merchantId, rows);
      });
      await invalidateMenuCache(app.redis, merchantId, req.log);
      return { items };
    },
  );

  /** The same rules as the customer's menu, at a chosen time; also for stores not open yet. */
  r.get(
    '/:merchantId/menu-schedules/preview',
    {
      schema: {
        tags,
        params,
        querystring: menuPreviewQuerySchema,
        response: { 200: menuPreviewSchema },
      },
      preHandler: requireMerchantPermission(),
    },
    async (req) => {
      const { merchantId } = req.params;
      const { dayOfWeek, time, cursor, limit } = req.query;
      const at = manilaWeekTime(dayOfWeek, time);
      return withMerchantContext(app.db, merchantId, async (tx) => {
        const schedules = (await loadSchedules(tx, [merchantId]))(merchantId);
        const hours = await tx.storeHours.findMany({ where: { merchantId } });
        const page = await scanPage({
          start: cursor ?? null,
          limit,
          fetch: (after: string | null, take) =>
            tx.product.findMany({
              where: { ...onSaleWhere(merchantId), isWholesaleOnly: false },
              select: { id: true, name: true, categoryId: true, basePriceCentavos: true },
              orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
              take,
              ...cursorArgs(after ?? undefined),
            }),
          keyOf: (p) => p.id,
          map: async (rows) =>
            rows.map((p) =>
              isVisibleOnMenu(p, schedules, at)
                ? { ...p, basePriceCentavos: Number(p.basePriceCentavos) }
                : null,
            ),
        });
        return { isStoreOpen: isOpenAt(hours, at), items: page.items, nextCursor: page.next };
      });
    },
  );

  r.put(
    '/:merchantId/menu-schedules/:scheduleId',
    {
      schema: {
        tags,
        params: scheduleParams,
        body: createMenuScheduleInputSchema,
        response: { 200: menuScheduleSchema },
      },
      preHandler: requireMerchantPermission('catalog.edit'),
    },
    async (req) => {
      const { merchantId, scheduleId } = req.params;
      const body = req.body;
      const updated = await withMerchantContext(app.db, merchantId, async (tx) => {
        await assertOwnIds(tx, merchantId, body.productIds, body.categoryIds);
        const { count } = await tx.menuSchedule.updateMany({
          where: { id: scheduleId, merchantId },
          data: {
            ...body,
            productIds: [...new Set(body.productIds)],
            categoryIds: [...new Set(body.categoryIds)],
          },
        });
        if (count === 0) throw new AppError('NOT_FOUND', 'Menu schedule not found');
        await catalogChanged(tx, merchantId);
        const row = await tx.menuSchedule.findUniqueOrThrow({ where: { id: scheduleId } });
        return toSchedule(tx, merchantId, row);
      });
      await invalidateMenuCache(app.redis, merchantId, req.log);
      return updated;
    },
  );

  r.delete(
    '/:merchantId/menu-schedules/:scheduleId',
    {
      schema: { tags, params: scheduleParams, response: { 204: z.null() } },
      preHandler: requireMerchantPermission('catalog.edit'),
    },
    async (req, reply) => {
      const { merchantId, scheduleId } = req.params;
      await withMerchantContext(app.db, merchantId, async (tx) => {
        const { count } = await tx.menuSchedule.deleteMany({
          where: { id: scheduleId, merchantId },
        });
        if (count === 0) throw new AppError('NOT_FOUND', 'Menu schedule not found');
        await catalogChanged(tx, merchantId);
      });
      await invalidateMenuCache(app.redis, merchantId, req.log);
      return reply.status(204).send(null);
    },
  );
}
