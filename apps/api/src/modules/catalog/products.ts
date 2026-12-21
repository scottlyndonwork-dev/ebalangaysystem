import {
  bulkProductsInputSchema,
  bulkProductsResultSchema,
  createProductInputSchema,
  cursorPageSchema,
  hasWholesale,
  listProductsQuerySchema,
  productSchema,
  reorderInputSchema,
  updateProductInputSchema,
} from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { type Tx, withMerchantContext } from '../../db.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import type { ZodTypeProvider } from '../../lib/zod-provider.js';
import { authOf, requireMerchantPermission } from '../../plugins/auth.js';
import { invalidateMenuCache, unscheduleProducts } from './menu-cache.js';
import {
  assertCategory,
  changeStock,
  cursorArgs,
  loadProduct,
  pageOf,
  productInclude,
  syncKeyProductAutoPause,
  toProduct,
} from './service.js';
import { catalogChanged, lockStock, productsChanged } from './events.js';

const tags = ['catalog'];
const params = z.object({ merchantId: z.uuid() });
const productParams = params.extend({ productId: z.uuid() });

type CreateInput = z.output<typeof createProductInputSchema>;
type UpdateInput = z.output<typeof updateProductInputSchema>;
type VariantInput = NonNullable<UpdateInput['variants']>[number];
type GroupInput = CreateInput['modifierGroups'][number];
type TierInput = CreateInput['wholesaleTiers'][number];

/** `next` is the product as it will be saved; `wanted`: this request asks for wholesale. */
async function assertWholesaleAllowed(
  tx: Tx,
  merchantId: string,
  wanted: boolean,
  next: { wholesaleEnabled: boolean; isWholesaleOnly: boolean },
) {
  if (next.isWholesaleOnly && !next.wholesaleEnabled) {
    throw new AppError('VALIDATION_FAILED', 'Turn on wholesale for this product first', {
      field: 'isWholesaleOnly',
    });
  }
  if (!wanted) return;
  const m = await tx.merchant.findUnique({
    where: { id: merchantId },
    select: { businessType: true, wholesaleEnabled: true },
  });
  if (!m || !hasWholesale(m)) {
    throw new AppError('FORBIDDEN', 'Turn on wholesale for your store first');
  }
}

function assertTierIndexes(tiers: TierInput[] | undefined, variantCount: number) {
  for (const t of tiers ?? []) {
    if (t.variantIndex !== null && t.variantIndex >= variantCount) {
      throw new AppError('VALIDATION_FAILED', 'Wholesale tier points at a missing variant', {
        field: 'wholesaleTiers',
      });
    }
  }
}

/** Variants by id must already belong to this product; returns the variants' ids in order. */
async function syncVariants(tx: Tx, productId: string, input: VariantInput[]): Promise<string[]> {
  const existing = await tx.variant.findMany({ where: { productId }, select: { id: true } });
  const known = new Set(existing.map((v) => v.id));
  for (const v of input) {
    if (v.id && !known.has(v.id)) throw new AppError('VALIDATION_FAILED', 'Unknown variant');
  }
  const keep = input.flatMap((v) => (v.id ? [v.id] : []));
  await tx.variant.deleteMany({ where: { productId, id: { notIn: keep } } });
  const ids: string[] = [];
  for (const [sortOrder, v] of input.entries()) {
    const data = {
      name: v.name,
      priceCentavos: BigInt(v.priceCentavos),
      sku: v.sku,
      isAvailable: v.isAvailable,
      sortOrder,
    };
    const row = v.id
      ? await tx.variant.update({ where: { id: v.id }, data })
      : await tx.variant.create({ data: { ...data, productId } });
    ids.push(row.id);
  }
  return ids;
}

async function syncModifierGroups(tx: Tx, productId: string, input: GroupInput[]) {
  const existing = await tx.modifierGroup.findMany({
    where: { productId },
    select: { id: true, modifiers: { select: { id: true } } },
  });
  const groups = new Map(existing.map((g) => [g.id, new Set(g.modifiers.map((m) => m.id))]));
  for (const g of input) {
    if (g.id && !groups.has(g.id))
      throw new AppError('VALIDATION_FAILED', 'Unknown modifier group');
    const opts = g.id ? groups.get(g.id) : new Set<string>();
    for (const o of g.options) {
      if (o.id && !opts?.has(o.id)) throw new AppError('VALIDATION_FAILED', 'Unknown modifier');
    }
  }
  const keep = input.flatMap((g) => (g.id ? [g.id] : []));
  await tx.modifierGroup.deleteMany({ where: { productId, id: { notIn: keep } } });
  for (const [sortOrder, g] of input.entries()) {
    const data = { name: g.name, minSelect: g.minSelect, maxSelect: g.maxSelect, sortOrder };
    const group = g.id
      ? await tx.modifierGroup.update({ where: { id: g.id }, data })
      : await tx.modifierGroup.create({ data: { ...data, productId } });
    const keepOpts = g.options.flatMap((o) => (o.id ? [o.id] : []));
    await tx.modifier.deleteMany({ where: { groupId: group.id, id: { notIn: keepOpts } } });
    for (const [optOrder, o] of g.options.entries()) {
      const od = {
        name: o.name,
        priceDeltaCentavos: BigInt(o.priceDeltaCentavos),
        isAvailable: o.isAvailable,
        sortOrder: optOrder,
      };
      if (o.id) await tx.modifier.update({ where: { id: o.id }, data: od });
      else await tx.modifier.create({ data: { ...od, groupId: group.id } });
    }
  }
}

async function replaceTiers(tx: Tx, productId: string, tiers: TierInput[], variantIds: string[]) {
  await tx.wholesalePrice.deleteMany({ where: { productId } });
  if (!tiers.length) return;
  await tx.wholesalePrice.createMany({
    data: tiers.map((t) => ({
      productId,
      variantId: t.variantIndex === null ? null : (variantIds[t.variantIndex] ?? null),
      minQty: t.minQuantity,
      unitPriceCentavos: BigInt(t.unitPriceCentavos),
    })),
  });
}

/**
 * Tracked products always have one level row per stock unit (the product, or each variant),
 * so inventory lists and the key-product check never miss a unit. Stale rows are removed.
 */
export async function ensureLevels(tx: Tx, merchantId: string, productId: string) {
  const p = await tx.product.findUniqueOrThrow({
    where: { id: productId },
    select: { trackInventory: true, variants: { select: { id: true } } },
  });
  if (!p.trackInventory) return;
  const units = p.variants.length ? p.variants.map((v) => v.id) : [null];
  if (p.variants.length) {
    await tx.inventoryLevel.deleteMany({ where: { productId, variantId: null } });
  }
  const have = await tx.inventoryLevel.findMany({
    where: { productId },
    select: { variantId: true },
  });
  const present = new Set(have.map((l) => l.variantId));
  const missing = units.filter((u) => !present.has(u));
  if (missing.length) {
    await tx.inventoryLevel.createMany({
      data: missing.map((variantId) => ({ merchantId, productId, variantId, quantity: 0 })),
    });
  }
}

/** Stock an item starts with. Items that were counted before change through inventory instead. */
async function setOpeningStock(
  tx: Tx,
  item: { merchantId: string; productId: string; actorUserId: string },
  opening: { variantId: string | null; quantity: number | undefined }[],
) {
  for (const { variantId, quantity } of opening) {
    if (quantity === undefined) continue;
    await changeStock(tx, {
      ...item,
      variantId,
      mode: 'set',
      quantity,
      reason: 'restock',
      note: 'Opening stock',
    });
  }
}

/** Opening stock must match what is counted: per variant when there are any. */
function assertOpeningStock(
  input: { initialStock?: number; variants?: VariantInput[] },
  counted: boolean,
  variantCount: number,
) {
  const given =
    input.initialStock !== undefined ||
    (input.variants ?? []).some((v) => v.initialStock !== undefined);
  if (given && !counted) {
    throw new AppError('VALIDATION_FAILED', 'Turn on stock tracking to set opening stock');
  }
  if (variantCount && input.initialStock !== undefined) {
    throw new AppError('VALIDATION_FAILED', 'Set opening stock per variant', {
      field: 'initialStock',
    });
  }
}

async function reorder(
  tx: Tx,
  model: 'product' | 'category',
  merchantId: string,
  ids: string[],
): Promise<void> {
  const where = { id: { in: ids }, merchantId };
  const found =
    model === 'product'
      ? await tx.product.count({ where: { ...where, deletedAt: null } })
      : await tx.category.count({ where });
  if (found !== ids.length) throw new AppError('VALIDATION_FAILED', `Unknown ${model} in list`);
  for (const [sortOrder, id] of ids.entries()) {
    if (model === 'product') await tx.product.update({ where: { id }, data: { sortOrder } });
    else await tx.category.update({ where: { id }, data: { sortOrder } });
  }
}

export { reorder };

const PRODUCT_ORDER: Record<
  z.output<typeof listProductsQuerySchema>['sort'],
  Prisma.ProductOrderByWithRelationInput[]
> = {
  menu: [{ sortOrder: 'asc' }, { id: 'asc' }],
  name: [{ name: 'asc' }, { id: 'asc' }],
  name_desc: [{ name: 'desc' }, { id: 'asc' }],
  price_asc: [{ basePriceCentavos: 'asc' }, { id: 'asc' }],
  price_desc: [{ basePriceCentavos: 'desc' }, { id: 'asc' }],
  newest: [{ id: 'desc' }],
};

function stockWhere(tx: Tx, stock: 'in' | 'low' | 'out'): Prisma.ProductWhereInput {
  const some = { inventoryLevels: { some: { quantity: { gt: 0 } } } };
  if (stock === 'in') return { OR: [{ trackInventory: false }, some] };
  if (stock === 'out') return { trackInventory: true, NOT: some };
  const { lowStockThreshold } = tx.inventoryLevel.fields;
  return {
    trackInventory: true,
    inventoryLevels: { some: { quantity: { gt: 0, lte: lowStockThreshold } } },
  };
}

const bump = { version: { increment: 1 } } as const;

/** All or nothing: every id must be a live product of this store. */
async function bulkUpdate(
  tx: Tx,
  merchantId: string,
  input: z.output<typeof bulkProductsInputSchema>,
): Promise<number> {
  const { ids } = input;
  const where = { id: { in: ids }, merchantId, deletedAt: null };
  const found = await tx.product.findMany({ where, select: { archivedAt: true } });
  if (found.length !== ids.length) throw new AppError('VALIDATION_FAILED', 'Unknown product');
  if (input.action === 'activate' && found.some((p) => p.archivedAt)) {
    throw new AppError('CONFLICT', 'Restore archived products before selling them');
  }
  const set = async (
    data: Prisma.ProductUncheckedUpdateManyInput,
    only: Prisma.ProductWhereInput = {},
  ) =>
    (await tx.product.updateMany({ where: { ...where, ...only }, data: { ...data, ...bump } }))
      .count;
  switch (input.action) {
    case 'activate':
      return set({ isAvailable: true }, { isAvailable: false });
    case 'deactivate':
      return set({ isAvailable: false }, { isAvailable: true });
    case 'archive':
      return set({ isAvailable: false, archivedAt: new Date() }, { archivedAt: null });
    case 'restore':
      return set({ archivedAt: null }, { archivedAt: { not: null } });
    case 'move':
      await assertCategory(tx, merchantId, input.categoryId);
      return set({ categoryId: input.categoryId });
    case 'delete': {
      const count = await set({ isAvailable: false, deletedAt: new Date() });
      await tx.cartItem.deleteMany({ where: { productId: { in: ids } } });
      await unscheduleProducts(tx, merchantId, ids);
      return count;
    }
  }
}

export async function productRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/:merchantId/products',
    {
      schema: {
        tags,
        params,
        querystring: listProductsQuerySchema,
        response: { 200: cursorPageSchema(productSchema) },
      },
      preHandler: requireMerchantPermission(),
    },
    async (req) => {
      const { merchantId } = req.params;
      const { cursor, limit, categoryId, q, available, key, featured, wholesale } = req.query;
      const { status, stock, sort } = req.query;
      return withMerchantContext(app.db, merchantId, async (tx) => {
        const rows = await tx.product.findMany({
          where: {
            merchantId,
            deletedAt: null,
            archivedAt: status === 'archived' ? { not: null } : null,
            ...(available !== undefined ? { isAvailable: available } : {}),
            ...(key !== undefined ? { isKey: key } : {}),
            ...(featured !== undefined ? { isFeatured: featured } : {}),
            ...(wholesale !== undefined ? { wholesaleEnabled: wholesale } : {}),
            AND: [
              status === 'active' || status === 'inactive'
                ? { isAvailable: status === 'active' }
                : {},
              categoryId ? { OR: [{ categoryId }, { category: { parentId: categoryId } }] } : {},
              stock ? stockWhere(tx, stock) : {},
              q
                ? {
                    OR: [
                      { name: { contains: q, mode: 'insensitive' } },
                      { sku: { equals: q, mode: 'insensitive' } },
                    ],
                  }
                : {},
            ],
          },
          include: productInclude,
          orderBy: PRODUCT_ORDER[sort],
          take: limit + 1,
          ...cursorArgs(cursor),
        });
        const page = pageOf(rows, limit);
        return { items: page.items.map(toProduct), nextCursor: page.nextCursor };
      });
    },
  );

  r.get(
    '/:merchantId/products/:productId',
    {
      schema: { tags, params: productParams, response: { 200: productSchema } },
      preHandler: requireMerchantPermission(),
    },
    async (req) => {
      const { merchantId, productId } = req.params;
      return withMerchantContext(app.db, merchantId, async (tx) =>
        toProduct(await loadProduct(tx, merchantId, productId)),
      );
    },
  );

  r.post(
    '/:merchantId/products',
    {
      schema: { tags, params, body: createProductInputSchema, response: { 201: productSchema } },
      preHandler: requireMerchantPermission('catalog.edit'),
    },
    async (req, reply) => {
      const { merchantId } = req.params;
      const { variants, modifierGroups, wholesaleTiers, initialStock, ...fields } = req.body;
      assertOpeningStock({ initialStock, variants }, fields.trackInventory, variants.length);
      assertTierIndexes(wholesaleTiers, variants.length);
      const actorUserId = authOf(req).userId;

      const product = await withMerchantContext(app.db, merchantId, async (tx) => {
        await assertCategory(tx, merchantId, fields.categoryId);
        const wholesaleEnabled = fields.wholesaleEnabled ?? wholesaleTiers.length > 0;
        await assertWholesaleAllowed(
          tx,
          merchantId,
          wholesaleEnabled || wholesaleTiers.length > 0,
          {
            wholesaleEnabled,
            isWholesaleOnly: fields.isWholesaleOnly,
          },
        );
        const last = await tx.product.aggregate({
          where: { merchantId, deletedAt: null },
          _max: { sortOrder: true },
        });
        const p = await tx.product.create({
          data: {
            ...fields,
            wholesaleEnabled,
            merchantId,
            basePriceCentavos: BigInt(fields.basePriceCentavos),
            compareAtPriceCentavos:
              fields.compareAtPriceCentavos === null ? null : BigInt(fields.compareAtPriceCentavos),
            sortOrder: (last._max.sortOrder ?? -1) + 1,
          },
        });
        const variantIds = await syncVariants(tx, p.id, variants);
        await syncModifierGroups(tx, p.id, modifierGroups);
        await replaceTiers(tx, p.id, wholesaleTiers, variantIds);
        await ensureLevels(tx, merchantId, p.id);

        await setOpeningStock(
          tx,
          { merchantId, productId: p.id, actorUserId },
          variants.length
            ? variants.map((v, i) => ({
                variantId: variantIds[i] ?? null,
                quantity: v.initialStock,
              }))
            : [{ variantId: null, quantity: initialStock }],
        );
        await productsChanged(tx, merchantId, [p.id]);
        await syncKeyProductAutoPause(tx, merchantId);
        return toProduct(await loadProduct(tx, merchantId, p.id));
      });
      return reply.status(201).send(product);
    },
  );

  r.patch(
    '/:merchantId/products/:productId',
    {
      schema: {
        tags,
        params: productParams,
        body: updateProductInputSchema,
        response: { 200: productSchema },
      },
      preHandler: requireMerchantPermission('catalog.edit'),
    },
    async (req) => {
      const { merchantId, productId } = req.params;
      const { version, variants, modifierGroups, wholesaleTiers, initialStock, ...fields } =
        req.body;

      return withMerchantContext(app.db, merchantId, async (tx) => {
        const current = await loadProduct(tx, merchantId, productId);
        if (fields.categoryId !== undefined)
          await assertCategory(tx, merchantId, fields.categoryId);
        if (fields.isAvailable && current.archivedAt) {
          throw new AppError('CONFLICT', 'Restore this product before selling it');
        }
        // Sending tiers turns wholesale on, unless the caller says otherwise.
        if (wholesaleTiers?.length) fields.wholesaleEnabled ??= true;
        await assertWholesaleAllowed(
          tx,
          merchantId,
          Boolean(fields.wholesaleEnabled || wholesaleTiers?.length),
          {
            wholesaleEnabled: fields.wholesaleEnabled ?? current.wholesaleEnabled,
            isWholesaleOnly: fields.isWholesaleOnly ?? current.isWholesaleOnly,
          },
        );
        assertTierIndexes(wholesaleTiers, variants?.length ?? current.variants.length);
        const had = current.variants.length;
        const has = variants?.length ?? had;
        assertOpeningStock(
          { initialStock, variants },
          fields.trackInventory ?? current.trackInventory,
          has,
        );
        // Someone may have sold or restocked since: counted stock is never overwritten from here.
        if (
          current.trackInventory &&
          (variants?.some((v) => v.id && v.initialStock !== undefined) ||
            (!had && initialStock !== undefined))
        ) {
          throw new AppError('VALIDATION_FAILED', 'Change stock through inventory', {
            field: 'initialStock',
          });
        }

        await lockStock(tx, [productId]);
        const { count } = await tx.product.updateMany({
          where: { id: productId, merchantId, version, deletedAt: null },
          data: {
            ...fields,
            ...(fields.basePriceCentavos !== undefined
              ? { basePriceCentavos: BigInt(fields.basePriceCentavos) }
              : {}),
            ...(fields.compareAtPriceCentavos !== undefined
              ? {
                  compareAtPriceCentavos:
                    fields.compareAtPriceCentavos === null
                      ? null
                      : BigInt(fields.compareAtPriceCentavos),
                }
              : {}),
            version: { increment: 1 },
          },
        });
        if (count === 0) {
          throw new AppError('CONFLICT', 'Product was changed by someone else; reload and retry', {
            currentVersion: current.version,
          });
        }
        const variantIds = variants
          ? await syncVariants(tx, productId, variants)
          : current.variants.map((v) => v.id);
        if (modifierGroups) await syncModifierGroups(tx, productId, modifierGroups);
        if (wholesaleTiers) await replaceTiers(tx, productId, wholesaleTiers, variantIds);
        await ensureLevels(tx, merchantId, productId);
        await setOpeningStock(
          tx,
          { merchantId, productId, actorUserId: authOf(req).userId },
          has
            ? (variants ?? []).map((v, i) => ({
                variantId: variantIds[i] ?? null,
                quantity: v.initialStock,
              }))
            : [{ variantId: null, quantity: initialStock }],
        );
        await productsChanged(tx, merchantId, [productId]);
        await syncKeyProductAutoPause(tx, merchantId);
        return toProduct(await loadProduct(tx, merchantId, productId));
      });
    },
  );

  /** Soft delete: past orders keep pointing at the product. */
  r.delete(
    '/:merchantId/products/:productId',
    {
      schema: { tags, params: productParams, response: { 204: z.null() } },
      preHandler: requireMerchantPermission('catalog.edit'),
    },
    async (req, reply) => {
      const { merchantId, productId } = req.params;
      await withMerchantContext(app.db, merchantId, async (tx) => {
        const { count } = await tx.product.updateMany({
          where: { id: productId, merchantId, deletedAt: null },
          data: { deletedAt: new Date(), isAvailable: false, version: { increment: 1 } },
        });
        if (count === 0) throw new AppError('NOT_FOUND', 'Product not found');
        await tx.cartItem.deleteMany({ where: { productId } });
        await unscheduleProducts(tx, merchantId, [productId]);
        await productsChanged(tx, merchantId, [productId]);
        await syncKeyProductAutoPause(tx, merchantId);
      });
      await invalidateMenuCache(app.redis, merchantId, req.log);
      return reply.status(204).send(null);
    },
  );

  r.post(
    '/:merchantId/products/bulk',
    {
      schema: {
        tags,
        params,
        body: bulkProductsInputSchema,
        response: { 200: bulkProductsResultSchema },
      },
      preHandler: requireMerchantPermission('catalog.edit'),
    },
    async (req) => {
      const { merchantId } = req.params;
      const result = await withMerchantContext(app.db, merchantId, async (tx) => {
        const updated = await bulkUpdate(tx, merchantId, req.body);
        if (updated) await productsChanged(tx, merchantId, req.body.ids);
        await syncKeyProductAutoPause(tx, merchantId);
        return { updated };
      });
      if (req.body.action === 'delete') await invalidateMenuCache(app.redis, merchantId, req.log);
      return result;
    },
  );

  r.put(
    '/:merchantId/products/order',
    {
      schema: { tags, params, body: reorderInputSchema, response: { 204: z.null() } },
      preHandler: requireMerchantPermission('catalog.edit'),
    },
    async (req, reply) => {
      const { merchantId } = req.params;
      await withMerchantContext(app.db, merchantId, async (tx) => {
        await reorder(tx, 'product', merchantId, req.body.ids);
        await catalogChanged(tx, merchantId);
      });
      return reply.status(204).send(null);
    },
  );
}
