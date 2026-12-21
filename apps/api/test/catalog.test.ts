import { randomUUID } from 'node:crypto';
import {
  ALL_MERCHANT_PERMISSIONS,
  type CatalogImportReport,
  type CursorPage,
  type InventoryItem,
  type MenuPreview,
  type MenuSchedule,
  type Product,
  type ProductCategory,
  Rooms,
  type StockMovement,
  toManilaParts,
  type UserRole,
} from '@ebalangay/shared';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildTestApp, randomPhone } from './helpers.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
let ctx: Ctx;

const api = () => request(ctx.app.server);
const auth = (token: string) => ({ authorization: `Bearer ${token}` });

function tokenFor(userId: string, roles: UserRole[] = ['customer']): string {
  return ctx.app.jwt.sign({
    typ: 'access',
    sub: userId,
    roles,
    app: 'merchant',
    sid: randomUUID(),
  });
}

/** Active store with an owner (all permissions) and a cashier (no catalog/inventory rights). */
async function store(businessType: 'restaurant' | 'supplier' = 'restaurant') {
  const db = ctx.app.db;
  const owner = await db.user.create({ data: { phone: randomPhone(), roles: ['merchant_owner'] } });
  const cashier = await db.user.create({
    data: { phone: randomPhone(), roles: ['merchant_staff'] },
  });
  const m = await db.merchant.create({
    data: {
      slug: `test-${randomUUID().slice(0, 8)}`,
      name: 'Test Store',
      businessType,
      status: 'active',
      phone: '+639171234567',
      addressLine: 'J.C. Aquino Ave',
      barangay: 'Libertad',
      city: 'Butuan City',
      province: 'Agusan del Norte',
      lat: 8.9475,
      lng: 125.5406,
    },
  });
  await db.merchantStaff.createMany({
    data: [
      {
        merchantId: m.id,
        userId: owner.id,
        displayName: 'Owner',
        rolePreset: 'owner',
        permissions: [...ALL_MERCHANT_PERMISSIONS],
      },
      {
        merchantId: m.id,
        userId: cashier.id,
        displayName: 'Cashier',
        rolePreset: 'cashier',
        permissions: ['orders.manage', 'pos.use'],
      },
    ],
  });
  const base = `/v1/merchants/${m.id}`;
  return { merchantId: m.id, base, owner: tokenFor(owner.id), cashier: tokenFor(cashier.id) };
}

type Store = Awaited<ReturnType<typeof store>>;

async function createProduct(s: Store, body: Record<string, unknown>): Promise<Product> {
  const res = await api().post(`${s.base}/products`).set(auth(s.owner)).send(body).expect(201);
  return res.body as Product;
}

async function stock(s: Store, productId: string, body: Record<string, unknown>, status = 200) {
  const res = await api()
    .post(`${s.base}/products/${productId}/stock`)
    .set(auth(s.owner))
    .send(body)
    .expect(status);
  return res.body as Product;
}

const merchantOf = (id: string) => ctx.app.db.merchant.findUniqueOrThrow({ where: { id } });

beforeAll(async () => {
  ctx = await buildTestApp({ env: { RATE_LIMIT_ENABLED: 'false' } });
});
afterAll(async () => {
  await ctx.close();
});

describe('categories', () => {
  it('creates, lists in order, reorders, renames and deletes', async () => {
    const s = await store();
    const mk = async (name: string) =>
      (await api().post(`${s.base}/categories`).set(auth(s.owner)).send({ name }).expect(201))
        .body as ProductCategory;
    const a = await mk('Meals');
    const b = await mk('Drinks');
    expect([a.sortOrder, b.sortOrder]).toEqual([0, 1]);

    await api()
      .put(`${s.base}/categories/order`)
      .set(auth(s.owner))
      .send({ ids: [b.id, a.id] })
      .expect(204);
    const list = (await api().get(`${s.base}/categories`).set(auth(s.owner)).expect(200))
      .body as CursorPage<ProductCategory>;
    expect(list.items.map((c) => c.name)).toEqual(['Drinks', 'Meals']);

    // Pagination walks every row once.
    const p1 = (await api().get(`${s.base}/categories?limit=1`).set(auth(s.owner)).expect(200))
      .body as CursorPage<ProductCategory>;
    const p2 = (
      await api()
        .get(`${s.base}/categories?limit=1&cursor=${p1.nextCursor}`)
        .set(auth(s.owner))
        .expect(200)
    ).body as CursorPage<ProductCategory>;
    expect([...p1.items, ...p2.items].map((c) => c.id)).toEqual([b.id, a.id]);
    expect(p2.nextCursor).toBeNull();

    const p = await createProduct(s, { name: 'Adobo', basePriceCentavos: 9000, categoryId: a.id });
    await api()
      .patch(`${s.base}/categories/${a.id}`)
      .set(auth(s.owner))
      .send({ name: 'Rice meals' })
      .expect(200);
    await api().delete(`${s.base}/categories/${a.id}`).set(auth(s.owner)).expect(204);
    const after = (await api().get(`${s.base}/products/${p.id}`).set(auth(s.owner)).expect(200))
      .body as Product;
    expect(after.categoryId).toBeNull();
  });

  it('requires catalog.edit and membership of the store', async () => {
    const s = await store();
    const other = await store();
    await api().post(`${s.base}/categories`).set(auth(s.cashier)).send({ name: 'X' }).expect(403);
    await api().get(`${s.base}/categories`).set(auth(s.cashier)).expect(200);
    await api().post(`${s.base}/categories`).set(auth(other.owner)).send({ name: 'X' }).expect(403);
  });

  it("can't attach another store's category to a product", async () => {
    const s = await store();
    const other = await store();
    const foreign = (
      await api()
        .post(`${other.base}/categories`)
        .set(auth(other.owner))
        .send({ name: 'Theirs' })
        .expect(201)
    ).body as ProductCategory;
    await api()
      .post(`${s.base}/products`)
      .set(auth(s.owner))
      .send({ name: 'X', basePriceCentavos: 100, categoryId: foreign.id })
      .expect(400);
  });
});

describe('products', () => {
  it('creates a product with variants, modifiers and opening stock', async () => {
    const s = await store();
    const p = await createProduct(s, {
      name: 'Milk tea',
      basePriceCentavos: 9900,
      dietaryTags: ['vegetarian', 'vegetarian'],
      trackInventory: true,
      variants: [
        { name: 'Regular', priceCentavos: 9900, initialStock: 10 },
        { name: 'Large', priceCentavos: 12900, initialStock: 0 },
      ],
      modifierGroups: [
        {
          name: 'Sinkers',
          minSelect: 0,
          maxSelect: 2,
          options: [
            { name: 'Pearls', priceDeltaCentavos: 1500 },
            { name: 'No ice', priceDeltaCentavos: 0 },
          ],
        },
      ],
    });
    expect(p.dietaryTags).toEqual(['vegetarian']);
    expect(p.variants.map((v) => [v.name, v.stock?.quantity])).toEqual([
      ['Regular', 10],
      ['Large', 0],
    ]);
    expect(p.variants[1]?.stock?.isSoldOut).toBe(true);
    expect(p.isSoldOut).toBe(false);
    expect(p.stock).toBeNull();
    expect(p.modifierGroups[0]?.options).toHaveLength(2);

    const moves = (
      await api()
        .get(`${s.base}/inventory/movements?productId=${p.id}`)
        .set(auth(s.owner))
        .expect(200)
    ).body as CursorPage<StockMovement>;
    expect(moves.items).toHaveLength(1);
    expect(moves.items[0]).toMatchObject({ delta: 10, reason: 'restock' });
  });

  it('updates with optimistic locking and syncs variants by id', async () => {
    const s = await store();
    const p = await createProduct(s, {
      name: 'Silog',
      basePriceCentavos: 8000,
      variants: [
        { name: 'Tapsilog', priceCentavos: 9000 },
        { name: 'Longsilog', priceCentavos: 8500 },
      ],
    });
    const [tapa] = p.variants;
    const res = await api()
      .patch(`${s.base}/products/${p.id}`)
      .set(auth(s.owner))
      .send({
        version: p.version,
        name: 'Silog meals',
        variants: [
          { id: tapa?.id, name: 'Tapsilog', priceCentavos: 9500 },
          { name: 'Bangsilog', priceCentavos: 9900 },
        ],
      })
      .expect(200);
    const updated = res.body as Product;
    expect(updated.version).toBe(p.version + 1);
    expect(updated.variants.map((v) => [v.name, v.priceCentavos])).toEqual([
      ['Tapsilog', 9500],
      ['Bangsilog', 9900],
    ]);
    expect(updated.variants[0]?.id).toBe(tapa?.id);

    // Stale version → 409, nothing changed.
    await api()
      .patch(`${s.base}/products/${p.id}`)
      .set(auth(s.owner))
      .send({ version: p.version, name: 'Lost update' })
      .expect(409);

    // A variant id from another product is rejected.
    const other = await createProduct(s, {
      name: 'Other',
      basePriceCentavos: 100,
      variants: [{ name: 'X', priceCentavos: 100 }],
    });
    await api()
      .patch(`${s.base}/products/${p.id}`)
      .set(auth(s.owner))
      .send({
        version: updated.version,
        variants: [{ id: other.variants[0]?.id, name: 'X', priceCentavos: 1 }],
      })
      .expect(400);
  });

  it('takes opening stock on update only for what was not counted before', async () => {
    const s = await store();
    const patch = async (body: Record<string, unknown>, status = 200) =>
      (
        await api()
          .patch(`${s.base}/products/${p.id}`)
          .set(auth(s.owner))
          .send({ version: p.version, ...body })
          .expect(status)
      ).body as Product;
    let p = await createProduct(s, { name: 'Turon', basePriceCentavos: 1500 });
    await patch({ initialStock: 5 }, 400);
    p = await patch({ trackInventory: true, isKey: true, initialStock: 12 });
    expect(p.stock?.quantity).toBe(12);
    expect((await merchantOf(s.merchantId)).autoPausedReason).toBeNull();
    await patch({ initialStock: 99 }, 400);

    // It gets sizes: each starts with its own stock, and the store stays open.
    p = await patch({ variants: [{ name: 'Small', priceCentavos: 1500, initialStock: 4 }] });
    const small = p.variants[0];
    expect(small?.stock?.quantity).toBe(4);
    const keep = { id: small?.id, name: 'Small', priceCentavos: 1500 };
    await patch({ variants: [{ ...keep, initialStock: 9 }] }, 400);
    p = await patch({
      variants: [keep, { name: 'Large', priceCentavos: 2500, initialStock: 7 }],
    });
    expect(p.variants.map((v) => v.stock?.quantity)).toEqual([4, 7]);
    expect((await merchantOf(s.merchantId)).autoPausedReason).toBeNull();
  });

  it('allows wholesale tiers only for suppliers and wholesalers', async () => {
    const retail = await store('restaurant');
    const body = {
      name: 'Rice 25kg',
      basePriceCentavos: 130000,
      variants: [{ name: 'Dinorado', priceCentavos: 140000 }],
      wholesaleTiers: [
        { minQuantity: 10, unitPriceCentavos: 120000 },
        { variantIndex: 0, minQuantity: 10, unitPriceCentavos: 130000 },
      ],
    };
    await api().post(`${retail.base}/products`).set(auth(retail.owner)).send(body).expect(403);

    const supplier = await store('supplier');
    const p = await createProduct(supplier, body);
    expect(p.wholesaleTiers).toEqual([
      { variantId: null, minQuantity: 10, unitPriceCentavos: 120000 },
      { variantId: p.variants[0]?.id, minQuantity: 10, unitPriceCentavos: 130000 },
    ]);
    await api()
      .post(`${supplier.base}/products`)
      .set(auth(supplier.owner))
      .send({
        ...body,
        wholesaleTiers: [{ variantIndex: 3, minQuantity: 2, unitPriceCentavos: 1 }],
      })
      .expect(400);
  });

  it('lists, searches, reorders and soft-deletes', async () => {
    const s = await store();
    const a = await createProduct(s, {
      name: 'Pancit Canton',
      basePriceCentavos: 5000,
      sku: 'PC-1',
    });
    const b = await createProduct(s, {
      name: 'Lumpia',
      basePriceCentavos: 3000,
      isAvailable: false,
    });
    const list = async (qs = '') =>
      (
        (await api().get(`${s.base}/products${qs}`).set(auth(s.owner)).expect(200))
          .body as CursorPage<Product>
      ).items.map((p) => p.name);
    expect(await list()).toEqual(['Pancit Canton', 'Lumpia']);
    expect(await list('?q=canton')).toEqual(['Pancit Canton']);
    expect(await list('?q=pc-1')).toEqual(['Pancit Canton']);
    expect(await list('?available=false')).toEqual(['Lumpia']);

    await api()
      .put(`${s.base}/products/order`)
      .set(auth(s.owner))
      .send({ ids: [b.id, a.id] })
      .expect(204);
    expect(await list()).toEqual(['Lumpia', 'Pancit Canton']);

    await api().delete(`${s.base}/products/${a.id}`).set(auth(s.owner)).expect(204);
    expect(await list()).toEqual(['Lumpia']);
    await api().get(`${s.base}/products/${a.id}`).set(auth(s.owner)).expect(404);
    await api().delete(`${s.base}/products/${a.id}`).set(auth(s.owner)).expect(404);
  });

  it("hides another store's products (authZ + RLS)", async () => {
    const s = await store();
    const other = await store();
    const p = await createProduct(other, { name: 'Secret', basePriceCentavos: 100 });
    await api().get(`${s.base}/products/${p.id}`).set(auth(s.owner)).expect(404);
    await api().get(`${other.base}/products/${p.id}`).set(auth(s.owner)).expect(403);
  });
});

describe('inventory', () => {
  it('sets and adjusts stock, rejects going negative, logs every movement', async () => {
    const s = await store();
    const p = await createProduct(s, {
      name: 'Pandesal',
      basePriceCentavos: 500,
      trackInventory: true,
    });
    expect(p.stock).toMatchObject({ quantity: 0, isSoldOut: true });
    expect(p.isSoldOut).toBe(true);

    let after = await stock(s, p.id, {
      mode: 'set',
      quantity: 20,
      reason: 'restock',
      lowStockThreshold: 5,
    });
    expect(after.stock).toMatchObject({ quantity: 20, isLow: false, isSoldOut: false });
    after = await stock(s, p.id, { mode: 'adjust', quantity: -16, reason: 'waste', note: 'stale' });
    expect(after.stock).toMatchObject({ quantity: 4, isLow: true });

    // The alert level alone: the count stays and nothing is logged.
    const move = { mode: 'adjust', quantity: 0, reason: 'adjustment' };
    await stock(s, p.id, move, 400);
    after = await stock(s, p.id, { ...move, lowStockThreshold: 3 });
    expect(after.stock).toMatchObject({ quantity: 4, lowStockThreshold: 3, isLow: false });
    await stock(s, p.id, { ...move, lowStockThreshold: 5 });

    const err = await api()
      .post(`${s.base}/products/${p.id}/stock`)
      .set(auth(s.owner))
      .send({ mode: 'adjust', quantity: -5, reason: 'adjustment' })
      .expect(422);
    expect(err.body.error.code).toBe('OUT_OF_STOCK');

    const moves = (await api().get(`${s.base}/inventory/movements`).set(auth(s.owner)).expect(200))
      .body as CursorPage<StockMovement>;
    expect(moves.items.map((m) => [m.delta, m.reason])).toEqual([
      [-16, 'waste'],
      [20, 'restock'],
    ]);

    const low = (await api().get(`${s.base}/inventory?low=true`).set(auth(s.owner)).expect(200))
      .body as CursorPage<InventoryItem>;
    expect(low.items.map((i) => i.productId)).toEqual([p.id]);
  });

  it('validates the stock target and permissions', async () => {
    const s = await store();
    const untracked = await createProduct(s, { name: 'Ice', basePriceCentavos: 100 });
    await stock(s, untracked.id, { mode: 'set', quantity: 1, reason: 'restock' }, 409);

    const withVariants = await createProduct(s, {
      name: 'Shirt',
      basePriceCentavos: 100,
      trackInventory: true,
      variants: [{ name: 'S', priceCentavos: 100 }],
    });
    await stock(s, withVariants.id, { mode: 'set', quantity: 1, reason: 'restock' }, 400);
    await stock(
      s,
      withVariants.id,
      { variantId: randomUUID(), mode: 'set', quantity: 1, reason: 'restock' },
      404,
    );
    const ok = await stock(s, withVariants.id, {
      variantId: withVariants.variants[0]?.id,
      mode: 'set',
      quantity: 3,
      reason: 'restock',
    });
    expect(ok.variants[0]?.stock?.quantity).toBe(3);

    await api()
      .post(`${s.base}/products/${withVariants.id}/stock`)
      .set(auth(s.cashier))
      .send({
        variantId: withVariants.variants[0]?.id,
        mode: 'set',
        quantity: 1,
        reason: 'restock',
      })
      .expect(403);
    // Sale/cancel come from orders, never by hand.
    await stock(s, untracked.id, { mode: 'set', quantity: 1, reason: 'sale' }, 400);
  });

  it('auto-pauses the store when a key product sells out and resumes on restock', async () => {
    const s = await store();
    const p = await createProduct(s, {
      name: 'Lechon',
      basePriceCentavos: 50000,
      trackInventory: true,
      isKey: true,
      initialStock: 2,
    });
    expect((await merchantOf(s.merchantId)).autoPausedReason).toBeNull();

    await stock(s, p.id, { mode: 'adjust', quantity: -2, reason: 'adjustment' });
    expect((await merchantOf(s.merchantId)).autoPausedReason).toBe('key_product_sold_out');

    await stock(s, p.id, { mode: 'set', quantity: 5, reason: 'restock' });
    expect((await merchantOf(s.merchantId)).autoPausedReason).toBeNull();

    // Un-keying a sold-out product lifts the pause too.
    const sold = await stock(s, p.id, { mode: 'set', quantity: 0, reason: 'adjustment' });
    expect((await merchantOf(s.merchantId)).autoPausedReason).toBe('key_product_sold_out');
    const patched = await api()
      .patch(`${s.base}/products/${p.id}`)
      .set(auth(s.owner))
      .send({ version: sold.version, isKey: false })
      .expect(200);
    // What the update didn't mention stays as it was.
    expect(patched.body).toMatchObject({ trackInventory: true, isKey: false });
    expect((await merchantOf(s.merchantId)).autoPausedReason).toBeNull();
  });
});

describe('product images', () => {
  const png = (w: number, h: number) =>
    sharp({ create: { width: w, height: h, channels: 3, background: '#e85d04' } })
      .png()
      .toBuffer();

  it('stores WebP thumb/display/full renditions and cleans up on delete', async () => {
    const s = await store();
    const p = await createProduct(s, { name: 'Halo-halo', basePriceCentavos: 12000 });
    const res = await api()
      .post(`${s.base}/products/${p.id}/images`)
      .set(auth(s.owner))
      .attach('file', await png(1600, 1200), 'photo.png')
      .expect(201);
    const withImage = res.body as Product;
    const img = withImage.images[0];
    if (!img) throw new Error('no image returned');
    expect(img?.thumbUrl).toMatch(/\/thumb\.webp$/);
    expect(withImage.version).toBe(p.version + 1);

    const keyOf = (url: string) => url.replace('https://cdn.test/', '');
    const meta = async (url: string) => {
      const o = ctx.storage.objects.get(`public/${keyOf(url)}`);
      if (!o) throw new Error(`missing ${url}`);
      expect(o.contentType).toBe('image/webp');
      return sharp(o.body).metadata();
    };
    expect(await meta(img.thumbUrl)).toMatchObject({ format: 'webp', width: 200, height: 200 });
    expect(await meta(img.displayUrl)).toMatchObject({ width: 800, height: 600 });
    expect(await meta(img.url)).toMatchObject({ width: 1600, height: 1200 });

    await api()
      .delete(`${s.base}/products/${p.id}/images/${img.id}`)
      .set(auth(s.owner))
      .expect(200);
    expect(ctx.storage.objects.has(`public/${keyOf(img.url)}`)).toBe(false);
  });

  it('rejects non-images and reorders', async () => {
    const s = await store();
    const p = await createProduct(s, { name: 'Kakanin', basePriceCentavos: 3000 });
    await api()
      .post(`${s.base}/products/${p.id}/images`)
      .set(auth(s.owner))
      .attach('file', Buffer.from('not an image'), 'x.png')
      .expect(400);
    await api().post(`${s.base}/products/${p.id}/images`).set(auth(s.owner)).expect(406);

    const up = async () =>
      (
        await api()
          .post(`${s.base}/products/${p.id}/images`)
          .set(auth(s.owner))
          .attach('file', await png(300, 300), 'a.png')
          .expect(201)
      ).body as Product;
    await up();
    const two = await up();
    const ids = two.images.map((i) => i.id).reverse();
    const reordered = (
      await api()
        .put(`${s.base}/products/${p.id}/images/order`)
        .set(auth(s.owner))
        .send({ ids })
        .expect(200)
    ).body as Product;
    expect(reordered.images.map((i) => i.id)).toEqual(ids);
  });
});

describe('menu schedules', () => {
  it("creates, replaces and deletes; rejects other stores' ids", async () => {
    const s = await store();
    const other = await store();
    const mine = await createProduct(s, { name: 'Champorado', basePriceCentavos: 6000 });
    const theirs = await createProduct(other, { name: 'Theirs', basePriceCentavos: 100 });
    const body = {
      name: 'Breakfast',
      dayOfWeek: 1,
      startTime: '06:00',
      endTime: '10:30',
      productIds: [mine.id],
    };
    await api()
      .post(`${s.base}/menu-schedules`)
      .set(auth(s.owner))
      .send({ ...body, productIds: [theirs.id] })
      .expect(400);
    await api()
      .post(`${s.base}/menu-schedules`)
      .set(auth(s.owner))
      .send({ ...body, endTime: '06:00' })
      .expect(400);
    const created = (
      await api().post(`${s.base}/menu-schedules`).set(auth(s.owner)).send(body).expect(201)
    ).body as MenuSchedule;
    const replaced = (
      await api()
        .put(`${s.base}/menu-schedules/${created.id}`)
        .set(auth(s.owner))
        .send({ ...body, startTime: '22:00', endTime: '02:00' })
        .expect(200)
    ).body as MenuSchedule;
    expect([replaced.startTime, replaced.endTime]).toEqual(['22:00', '02:00']);
    await api().delete(`${s.base}/menu-schedules/${created.id}`).set(auth(s.owner)).expect(204);
    const list = (await api().get(`${s.base}/menu-schedules`).set(auth(s.owner)).expect(200))
      .body as CursorPage<MenuSchedule>;
    expect(list.items).toHaveLength(0);
  });

  it('saves one window over several days, or nothing at all', async () => {
    const s = await store();
    const other = await store();
    const pancit = await createProduct(s, { name: 'Pancit', basePriceCentavos: 9000 });
    const save = (body: object, status = 200, by = s) =>
      api().put(`${by.base}/menu-schedules/window`).set(auth(by.owner)).send(body).expect(status);
    const items = async () =>
      (
        (await api().get(`${s.base}/menu-schedules`).set(auth(s.owner)).expect(200))
          .body as CursorPage<MenuSchedule>
      ).items;
    const window = {
      name: 'Lunch',
      days: [1, 2, 3],
      startTime: '10:00',
      endTime: '15:00',
      productIds: [pancit.id],
    };
    const made = (await save({ window })).body as { items: MenuSchedule[] };
    expect(made.items.map((i) => i.dayOfWeek)).toEqual([1, 2, 3]);
    expect(made.items[0]?.products).toEqual([{ id: pancit.id, name: 'Pancit' }]);
    const replaces = made.items.map((i) => i.id);

    // A mistake keeps what was there.
    await save({ replaces, window: { ...window, categoryIds: [randomUUID()] } }, 400);
    await save({ replaces, window: { ...window, days: [] } }, 400);
    await save({ replaces, window: { ...window, days: [1, 1] } }, 400);
    await save({ replaces: [], window: null }, 400);
    await save({ replaces, window: null }, 409, other);
    expect((await items()).map((i) => i.id).sort()).toEqual([...replaces].sort());

    await save({ replaces, window: { ...window, days: [2, 6] } });
    expect((await items()).map((i) => i.dayOfWeek)).toEqual([2, 6]);
    // The same edit from an old page would add the window a second time.
    await save({ replaces, window }, 409);
    await api()
      .put(`${s.base}/menu-schedules/window`)
      .set(auth(s.cashier))
      .send({ window })
      .expect(403);

    // Without its only product it would hold the whole menu, so it goes off.
    await api().delete(`${s.base}/products/${pancit.id}`).set(auth(s.owner)).expect(204);
    expect(await items()).toEqual([
      expect.objectContaining({ productIds: [], products: [], isActive: false }),
      expect.objectContaining({ productIds: [], products: [], isActive: false }),
    ]);
    await save({ replaces: (await items()).map((i) => i.id), window: null });
    expect(await items()).toEqual([]);
  });

  it('previews the menu of any day and time', async () => {
    const s = await store();
    const category = async (body: object) =>
      (await api().post(`${s.base}/categories`).set(auth(s.owner)).send(body).expect(201))
        .body as ProductCategory;
    const meals = await category({ name: 'Meals' });
    const rice = await category({ name: 'Rice', parentId: meals.id });
    await createProduct(s, { name: 'Adobo', basePriceCentavos: 9000, categoryId: rice.id });
    await createProduct(s, { name: 'Kape', basePriceCentavos: 3000 });
    await createProduct(s, { name: 'Off', basePriceCentavos: 3000, isAvailable: false });
    await ctx.app.db.storeHours.create({
      data: { merchantId: s.merchantId, dayOfWeek: 1, opensAt: '07:00', closesAt: '20:00' },
    });
    const window = { name: 'Lunch', startTime: '10:00', endTime: '15:00', days: [1] };
    await api()
      .put(`${s.base}/menu-schedules/window`)
      .set(auth(s.owner))
      .send({ window: { ...window, categoryIds: [meals.id] } })
      .expect(200);
    const at = async (qs: string) => {
      const res = await api()
        .get(`${s.base}/menu-schedules/preview?${qs}`)
        .set(auth(s.owner))
        .expect(200);
      const body = res.body as MenuPreview;
      return [body.isStoreOpen, ...body.items.map((p) => p.name)];
    };
    expect(await at('dayOfWeek=1&time=08:00')).toEqual([true, 'Kape']);
    expect(await at('dayOfWeek=1&time=10:00')).toEqual([true, 'Adobo', 'Kape']);
    expect(await at('dayOfWeek=1&time=15:00')).toEqual([true, 'Kape']);
    expect(await at('dayOfWeek=2&time=12:00')).toEqual([false, 'Kape']);
    await api()
      .get(`${s.base}/menu-schedules/preview?dayOfWeek=7&time=12:00`)
      .set(auth(s.owner))
      .expect(400);
  });
});

describe('CSV import', () => {
  const upload = (s: Store, csv: string, qs = '') =>
    api()
      .post(`${s.base}/catalog/import${qs}`)
      .set(auth(s.owner))
      .attach('file', Buffer.from(csv), 'catalog.csv');

  it('reports every row error and writes nothing', async () => {
    const s = await store();
    const csv = [
      'name,price,sku,category,stock,track_inventory,dietary_tags',
      'Adobo,90,A1,Meals,,,',
      ',abc,A2,Meals,,,',
      'Sinigang,120,A1,Meals,5,,keto',
    ].join('\n');
    const report = (await upload(s, csv).expect(200)).body as CatalogImportReport;
    expect(report.applied).toBe(false);
    expect(report.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ line: 3, column: 'name', code: 'required' }),
        expect.objectContaining({ line: 3, column: 'price', code: 'not_money' }),
        expect.objectContaining({
          line: 4,
          column: 'sku',
          code: 'duplicate_sku',
          params: { line: 2 },
        }),
        expect.objectContaining({ line: 4, column: 'stock', code: 'stock_not_tracked' }),
        expect.objectContaining({
          line: 4,
          column: 'dietary_tags',
          code: 'unknown_tags',
          params: { tags: 'keto' },
        }),
      ]),
    );
    // A bad price is not also reported as missing.
    expect(report.errors.filter((e) => e.line === 3 && e.column === 'price')).toHaveLength(1);
    expect(await ctx.app.db.product.count({ where: { merchantId: s.merchantId } })).toBe(0);
    expect(await ctx.app.db.category.count({ where: { merchantId: s.merchantId } })).toBe(0);
  });

  it('rejects unknown columns', async () => {
    const s = await store();
    const report = (await upload(s, 'name,price,colour\nA,1,red').expect(200))
      .body as CatalogImportReport;
    expect(report.errors[0]).toMatchObject({
      line: 1,
      code: 'unknown_columns',
      params: { columns: 'colour' },
      message: expect.stringContaining('colour'),
    });
  });

  it('dry-runs, then creates and updates by SKU in one go', async () => {
    const s = await store();
    const existing = await createProduct(s, {
      name: 'Old name',
      basePriceCentavos: 100,
      sku: 'B1',
    });
    const csv = [
      '﻿Name,Price,SKU,Category,Stock,Track_Inventory,Dietary_Tags,Is_Key',
      'Bibingka,"1,250.50",B1,Kakanin,8,true,vegetarian|gluten_free,',
      'Puto,45,,kakanin,,,,',
      'Taho,25,T1,Drinks,0,yes,,true',
    ].join('\r\n');

    const dry = (await upload(s, csv, '?dryRun=true').expect(200)).body as CatalogImportReport;
    expect(dry).toMatchObject({
      applied: false,
      rowCount: 3,
      created: 2,
      updated: 1,
      categoriesCreated: 2,
    });
    expect(dry.errors).toEqual([]);
    expect(await ctx.app.db.product.count({ where: { merchantId: s.merchantId } })).toBe(1);

    const done = (await upload(s, csv).expect(200)).body as CatalogImportReport;
    expect(done).toMatchObject({ applied: true, created: 2, updated: 1, categoriesCreated: 2 });

    const updated = (
      await api().get(`${s.base}/products/${existing.id}`).set(auth(s.owner)).expect(200)
    ).body as Product;
    expect(updated).toMatchObject({
      name: 'Bibingka',
      basePriceCentavos: 125050,
      trackInventory: true,
      dietaryTags: ['vegetarian', 'gluten_free'],
      stock: { quantity: 8 },
    });
    const cats = await ctx.app.db.category.findMany({ where: { merchantId: s.merchantId } });
    expect(cats.map((c) => c.name).sort()).toEqual(['Drinks', 'Kakanin']);
    // Taho is a key product imported at 0 stock → store auto-paused.
    expect((await merchantOf(s.merchantId)).autoPausedReason).toBe('key_product_sold_out');
  });

  it('imports the good rows of a 200-row file and reports the 3 bad ones', async () => {
    const s = await store();
    const rows = Array.from({ length: 200 }, (_, i) => `Item ${i},${i + 1}.50,S${i},Meals > Rice`);
    rows[9] = ',10,S9,Meals'; // line 11: no name
    rows[99] = 'Bad price,ten pesos,S99,Only Here'; // line 101
    rows[199] = 'Adobo, spicy,120,S199,Meals'; // line 201: comma without quotes
    const csv = ['name,price,sku,category', ...rows].join('\r\n');

    const dry = (await upload(s, csv, '?dryRun=true').expect(200)).body as CatalogImportReport;
    expect(dry).toMatchObject({ applied: false, rowCount: 200, invalidRows: 3, created: 197 });
    expect([...new Set(dry.errors.map((e) => e.line))]).toEqual([11, 101, 201]);
    expect((await upload(s, csv).expect(200)).body).toMatchObject({ applied: false });
    expect(await ctx.app.db.product.count({ where: { merchantId: s.merchantId } })).toBe(0);

    const done = (await upload(s, csv, '?skipInvalid=true').expect(200))
      .body as CatalogImportReport;
    expect(done).toMatchObject({ applied: true, invalidRows: 3, created: 197 });
    expect(done.errors).toEqual(dry.errors);
    expect(await ctx.app.db.product.count({ where: { merchantId: s.merchantId } })).toBe(197);
    // The bad row's category is not made; the subcategory sits under its parent.
    const cats = await ctx.app.db.category.findMany({
      where: { merchantId: s.merchantId },
      include: { parent: true },
    });
    expect(cats.map((c) => [c.name, c.parent?.name ?? null]).sort()).toEqual([
      ['Meals', null],
      ['Rice', 'Meals'],
    ]);
  });

  it('exports what it can import again', async () => {
    const s = await store();
    const csv = [
      'name,price,sku,category,description,featured,track_inventory,stock',
      '"Halo-halo, ""special""",99.05,H1,Desserts > Cold,"Line 1\nLine 2",true,true,4',
      "'=Sum,5,H2,,,,,",
    ].join('\n');
    const first = (await upload(s, csv).expect(200)).body as CatalogImportReport;
    expect(first).toMatchObject({ applied: true, created: 2 });
    const get = async () =>
      (await api().get(`${s.base}/catalog/export`).set(auth(s.owner)).expect(200)).text;
    const exported = await get();
    expect(exported).toContain('"Halo-halo, ""special""",99.05,H1,Desserts > Cold');
    expect(exported).toContain("'=Sum,5.00,H2");
    const again = (await upload(s, exported).expect(200)).body as CatalogImportReport;
    expect(again).toMatchObject({ applied: true, created: 0, updated: 2, categoriesCreated: 0 });
    expect(await get()).toBe(exported);
    expect(
      await ctx.app.db.product.findFirst({ where: { merchantId: s.merchantId, sku: 'H2' } }),
    ).toMatchObject({ name: '=Sum' });
    await api().get(`${s.base}/catalog/export`).set(auth(s.cashier)).expect(403);
  });
});

describe('subcategories', () => {
  const make = async (s: Store, name: string, parentId: string | null = null, status = 201) =>
    (
      await api()
        .post(`${s.base}/categories`)
        .set(auth(s.owner))
        .send({ name, parentId })
        .expect(status)
    ).body as ProductCategory;
  const publicNames = async (s: Store) =>
    (
      (await api().get(`/v1/stores/${s.merchantId}/products`).expect(200)).body as CursorPage<{
        name: string;
      }>
    ).items.map((p) => p.name);

  it('nests one level, and a parent covers what is inside it', async () => {
    const s = await store();
    const other = await store();
    const meals = await make(s, 'Meals');
    const rice = await make(s, 'Rice meals', meals.id);
    expect(rice.parentId).toBe(meals.id);
    await make(s, 'Too deep', rice.id, 400);
    await make(s, 'Not mine', (await make(other, 'Theirs')).id, 400);
    const patch = (id: string, body: object) =>
      api().patch(`${s.base}/categories/${id}`).set(auth(s.owner)).send(body);
    await patch(meals.id, { parentId: meals.id }).expect(400);
    const drinks = await make(s, 'Drinks');
    await patch(meals.id, { parentId: drinks.id }).expect(400);

    await createProduct(s, { name: 'Tapsilog', basePriceCentavos: 9000, categoryId: rice.id });
    const inMeals = await api()
      .get(`${s.base}/products?categoryId=${meals.id}`)
      .set(auth(s.owner))
      .expect(200);
    expect((inMeals.body as CursorPage<Product>).items).toHaveLength(1);
    const menu = (await api().get(`/v1/stores/${s.merchantId}/categories`).expect(200))
      .body as CursorPage<{ name: string; parentId: string | null; productCount: number }>;
    expect(menu.items).toMatchObject([
      { name: 'Meals', parentId: null, productCount: 1 },
      { name: 'Rice meals', parentId: meals.id, productCount: 1 },
    ]);

    // Turning the parent off hides the subcategory's products too.
    await patch(meals.id, { isActive: false }).expect(200);
    expect(await publicNames(s)).toEqual([]);
    await patch(meals.id, { isActive: true }).expect(200);
    expect(await publicNames(s)).toEqual(['Tapsilog']);

    // A schedule on the parent covers it as well: this one ended a moment after midnight.
    const day = toManilaParts(new Date()).dayOfWeek;
    const schedule = await api()
      .post(`${s.base}/menu-schedules`)
      .set(auth(s.owner))
      .send({
        name: 'Other day',
        dayOfWeek: (day + 3) % 7,
        startTime: '10:00',
        endTime: '15:00',
        categoryIds: [meals.id],
      })
      .expect(201);
    expect(await publicNames(s)).toEqual([]);

    // Deleting the only category must not turn the schedule into "the whole menu".
    await createProduct(s, { name: 'Kape', basePriceCentavos: 3000 });
    await api().delete(`${s.base}/categories/${meals.id}`).set(auth(s.owner)).expect(204);
    expect((await publicNames(s)).sort()).toEqual(['Kape', 'Tapsilog']);
    const left = await ctx.app.db.menuSchedule.findUniqueOrThrow({
      where: { id: (schedule.body as MenuSchedule).id },
    });
    expect(left).toMatchObject({ isActive: false, categoryIds: [] });
  });
});

describe('filters, bulk changes and archive', () => {
  it('filters by status, stock and flags, and sorts', async () => {
    const s = await store();
    const mk = (name: string, price: number, body: object = {}) =>
      createProduct(s, { name, basePriceCentavos: price, ...body });
    await mk('B untracked', 300, { isFeatured: true });
    await mk('C plenty', 200, { trackInventory: true, initialStock: 50 });
    await mk('A low', 100, { trackInventory: true, initialStock: 2 });
    await mk('D out', 400, { trackInventory: true, isAvailable: false });
    const list = async (qs: string) =>
      (
        (await api().get(`${s.base}/products?${qs}`).set(auth(s.owner)).expect(200))
          .body as CursorPage<Product>
      ).items.map((p) => p.name[0]);
    expect(await list('stock=in')).toEqual(['B', 'C', 'A']);
    expect(await list('stock=low')).toEqual(['A']);
    expect(await list('stock=out')).toEqual(['D']);
    expect(await list('status=inactive')).toEqual(['D']);
    expect(await list('featured=true')).toEqual(['B']);
    expect(await list('sort=name')).toEqual(['A', 'B', 'C', 'D']);
    expect(await list('sort=name_desc')).toEqual(['D', 'C', 'B', 'A']);
    expect(await list('sort=price_desc')).toEqual(['D', 'B', 'C', 'A']);
    expect(await list('sort=newest&limit=2')).toEqual(['D', 'A']);
  });

  it('changes many at once, all or nothing, and keeps archived products off sale', async () => {
    const s = await store();
    const other = await store();
    const a = await createProduct(s, { name: 'A', basePriceCentavos: 100, sku: 'A1' });
    const b = await createProduct(s, { name: 'B', basePriceCentavos: 100 });
    const theirs = await createProduct(other, { name: 'X', basePriceCentavos: 100 });
    const bulk = (body: object, token = s.owner) =>
      api().post(`${s.base}/products/bulk`).set(auth(token)).send(body);
    const row = (id: string) => ctx.app.db.product.findUniqueOrThrow({ where: { id } });

    await bulk({ action: 'deactivate', ids: [a.id, theirs.id] }).expect(400);
    expect((await row(a.id)).isAvailable).toBe(true);
    await bulk({ action: 'deactivate', ids: [a.id] }, s.cashier).expect(403);
    const off = await bulk({ action: 'deactivate', ids: [a.id, b.id] }).expect(200);
    expect(off.body).toEqual({ updated: 2 });

    await bulk({ action: 'archive', ids: [a.id] }).expect(200);
    const names = async (qs = '') =>
      (
        (await api().get(`${s.base}/products${qs}`).set(auth(s.owner)).expect(200))
          .body as CursorPage<Product>
      ).items.map((p) => p.name);
    expect(await names()).toEqual(['B']);
    expect(await names('?status=archived')).toEqual(['A']);
    // No way back on sale except restoring it.
    await bulk({ action: 'activate', ids: [a.id] }).expect(409);
    const { version } = await row(a.id);
    await api()
      .patch(`${s.base}/products/${a.id}`)
      .set(auth(s.owner))
      .send({ version, isAvailable: true })
      .expect(409);
    const csv = Buffer.from('sku,available\nA1,true');
    const report = await api()
      .post(`${s.base}/catalog/import`)
      .set(auth(s.owner))
      .attach('file', csv, 'c.csv')
      .expect(200);
    expect(report.body).toMatchObject({ applied: false, errors: [{ line: 2, column: 'sku' }] });

    await bulk({ action: 'restore', ids: [a.id] }).expect(200);
    expect(await row(a.id)).toMatchObject({ archivedAt: null, isAvailable: false });
    await bulk({ action: 'delete', ids: [a.id, b.id] }).expect(200);
    expect(await names()).toEqual([]);
    expect((await row(a.id)).deletedAt).not.toBeNull();
  });
});

describe('wholesale switch', () => {
  it('opens wholesale to any store that turns it on, and keeps wholesale-only items private', async () => {
    const s = await store();
    const body = {
      name: 'Sack of rice',
      basePriceCentavos: 250_000,
      isWholesaleOnly: true,
      wholesaleTiers: [{ minQuantity: 10, unitPriceCentavos: 200_000 }],
    };
    const post = (b: object) => api().post(`${s.base}/products`).set(auth(s.owner)).send(b);
    await post(body).expect(403);
    const settings = (b: object) => api().patch(s.base).set(auth(s.owner)).send(b).expect(200);
    expect((await settings({ wholesaleEnabled: true })).body).toMatchObject({
      wholesaleEnabled: true,
    });
    await post({ ...body, wholesaleEnabled: false }).expect(400);
    const p = (await post(body).expect(201)).body as Product;
    expect(p).toMatchObject({ wholesaleEnabled: true, isWholesaleOnly: true });

    // A wholesale buyer is the owner of a verified, active store.
    const buyerStore = await store();
    await ctx.app.db.merchant.update({
      where: { id: buyerStore.merchantId },
      data: { verifiedBadge: true },
    });
    const shopper = tokenFor(
      (await ctx.app.db.user.create({ data: { phone: randomPhone(), roles: ['customer'] } })).id,
    );
    const see = (token?: string) => {
      const req = api().get(`/v1/stores/${s.merchantId}/products/${p.id}`);
      return token ? req.set(auth(token)) : req;
    };
    const addToCart = (token: string) =>
      api()
        .post('/v1/carts/items')
        .set(auth(token))
        .send({ merchantId: s.merchantId, productId: p.id, quantity: 10 });
    await see().expect(404);
    await see(shopper).expect(404);
    expect((await see(buyerStore.owner).expect(200)).body).toMatchObject({
      isWholesaleOnly: true,
      wholesaleTiers: [{ minQuantity: 10 }],
    });
    await addToCart(shopper).expect(404);

    await settings({ wholesaleEnabled: false });
    await see(buyerStore.owner).expect(404);
    await addToCart(buyerStore.owner).expect(404);
  });
});

describe('live updates', () => {
  const eventsOf = (s: Store) =>
    ctx.app.db.outboxEvent.findMany({
      where: { rooms: { has: Rooms.store(s.merchantId) } },
      orderBy: { id: 'asc' },
      select: { event: true, payload: true, rooms: true },
    });

  it('every product and stock change is announced to staff and customers, without counts', async () => {
    const s = await store();
    const p = await createProduct(s, {
      name: 'Halo-halo',
      basePriceCentavos: 8000,
      trackInventory: true,
    });
    await stock(s, p.id, { mode: 'set', quantity: 7, reason: 'restock' });
    const before = await ctx.app.db.product.findUniqueOrThrow({ where: { id: p.id } });
    await stock(s, p.id, { mode: 'set', quantity: 0, reason: 'adjustment' });
    const after = await ctx.app.db.product.findUniqueOrThrow({ where: { id: p.id } });
    // The editor's lock is untouched, so a sale never makes someone's open edit fail.
    expect(after.version).toBe(before.version);
    expect(after.eventVersion).toBe(before.eventVersion + 1);

    const events = (await eventsOf(s)).filter((e) => e.event === 'product.updated');
    expect(events).toHaveLength(3);
    const last = JSON.stringify(events.at(-1)?.payload);
    expect(last).toContain('"isSoldOut":true');
    expect(events.at(-1)?.rooms.sort()).toEqual([
      Rooms.merchant(s.merchantId),
      Rooms.store(s.merchantId),
    ]);
    expect(last).not.toMatch(/stock|quantity/i);
  });

  it('large changes send one menu event instead of one per product', async () => {
    const s = await store();
    const ids: string[] = [];
    for (let i = 0; i < 11; i++) {
      ids.push((await createProduct(s, { name: `Item ${i}`, basePriceCentavos: 1000 })).id);
    }
    const count = async (event: string) =>
      (await eventsOf(s)).filter((e) => e.event === event).length;
    const singles = await count('product.updated');
    await api()
      .post(`${s.base}/products/bulk`)
      .set(auth(s.owner))
      .send({ ids, action: 'deactivate' })
      .expect(200);
    expect(await count('product.updated')).toBe(singles);
    expect(await count('store.catalog_changed')).toBe(1);
  });

  it('pausing the store is announced with a rising version', async () => {
    const s = await store();
    await api().post(`${s.base}/pause`).set(auth(s.owner)).send({ minutes: 30 }).expect(200);
    await api().post(`${s.base}/resume`).set(auth(s.owner)).expect(200);
    const updates = (await eventsOf(s)).filter((e) => e.event === 'store.updated');
    expect(updates).toHaveLength(2);
    expect(JSON.stringify(updates[0]?.payload)).toContain('"isOpen":false');
  });
});
