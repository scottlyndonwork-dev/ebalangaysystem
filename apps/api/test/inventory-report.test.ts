import { randomUUID } from 'node:crypto';
import {
  addManilaDays,
  type Cart,
  type CursorPage,
  type InventoryItem,
  type InventoryReport,
  manilaDateKey,
  type MerchantOrder,
  type Order,
  startOfManilaDay,
  type StockMovement,
  toManilaParts,
} from '@ebalangay/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rebuildForecasts } from '../src/modules/catalog/forecast.js';
import { renderDeliveryReceipt } from '../src/modules/orders/delivery-receipt.js';
import { bearer, fixtures } from './fixtures.js';
import { buildTestApp } from './helpers.js';
import { pdfText } from './pdf-text.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
let ctx: Ctx;
const fx = fixtures(() => ctx);
const db = () => ctx.app.db;
const api = () => request(ctx.app.server);
type Store = Awaited<ReturnType<typeof fx.store>>;

const HOUR = 3_600_000;
const today = startOfManilaDay(new Date());
/** Noon in Manila, `n` days before today. */
const noon = (n: number) => new Date(addManilaDays(today, -n).getTime() + 12 * HOUR);

const get = (s: Store, path: string, token = s.owner) =>
  api().get(`${s.base}${path}`).set(bearer(token));
const stock = (s: Store, productId: string, body: object) =>
  api().post(`${s.base}/products/${productId}/stock`).set(bearer(s.owner)).send(body);

beforeAll(async () => {
  ctx = await buildTestApp({ env: { RATE_LIMIT_ENABLED: 'false' } });
  await fx.zone();
});
afterAll(async () => {
  await ctx.close();
});

describe('daily movement report', () => {
  const move = (
    merchantId: string,
    productId: string,
    createdAt: Date,
    reason: string,
    delta: number,
  ) => db().inventoryMovement.create({ data: { merchantId, productId, createdAt, reason, delta } });

  it('adds up a past day and works out opening and closing stock', async () => {
    const s = await fx.store();
    // 100 at the start; 2 days ago -> 94, 1 day ago -> 114, today -> 110.
    const p = await fx.product(s.merchantId, { name: 'Bigas', stock: 110 });
    const other = await fx.product(s.merchantId, { name: 'Asukal', stock: 5 });
    await move(s.merchantId, p.id, noon(2), 'sale', -5);
    await move(s.merchantId, p.id, noon(2), 'walk_in', -4);
    await move(s.merchantId, p.id, noon(2), 'cancel', 2);
    await move(s.merchantId, p.id, noon(2), 'waste', -1);
    await move(s.merchantId, p.id, noon(2), 'adjustment', 2);
    // 23:59 and 00:00 fall on different days in Manila.
    await move(s.merchantId, p.id, new Date(today.getTime() - 60_000), 'restock', 20);
    await move(s.merchantId, p.id, today, 'sale', -4);
    await move(s.merchantId, other.id, noon(2), 'sale', -3);

    const date = manilaDateKey(noon(2));
    const r = (await get(s, `/inventory/report?date=${date}`).expect(200)).body as InventoryReport;
    expect(r.date).toBe(date);
    expect(r.items).toHaveLength(2);
    expect(r.items.find((i) => i.productId === p.id)).toMatchObject({
      productName: 'Bigas',
      opening: 100,
      sold: 5,
      walkIn: 4,
      cancelled: 2,
      wasted: 1,
      restocked: 0,
      returned: 0,
      adjusted: 2,
      closing: 94,
    });
    expect(r.totals).toMatchObject({ sold: 8, walkIn: 4, cancelled: 2, wasted: 1, adjusted: 2 });

    const yesterday = (await get(s, `/inventory/report?date=${manilaDateKey(noon(1))}`).expect(200))
      .body as InventoryReport;
    expect(yesterday.items).toMatchObject([{ opening: 94, restocked: 20, closing: 114 }]);
    const now = (await get(s, '/inventory/report').expect(200)).body as InventoryReport;
    expect(now.items).toMatchObject([{ opening: 114, sold: 4, closing: 110 }]);

    // Pages cover every item once, and the totals stay those of the whole day.
    const first = (await get(s, `/inventory/report?date=${date}&limit=1`).expect(200))
      .body as InventoryReport;
    const second = (
      await get(s, `/inventory/report?date=${date}&limit=1&cursor=${first.nextCursor}`).expect(200)
    ).body as InventoryReport;
    expect([...first.items, ...second.items].map((i) => i.productId).sort()).toEqual(
      [p.id, other.id].sort(),
    );
    expect(second.nextCursor).toBeNull();
    expect(second.totals.sold).toBe(8);
  });

  it('refuses days to come, days that do not exist, and other stores', async () => {
    const s = await fx.store();
    const outsider = await fx.store();
    const tomorrow = manilaDateKey(addManilaDays(today, 1));
    await get(s, `/inventory/report?date=${tomorrow}`).expect(400);
    await get(s, '/inventory/report?date=2026-02-31').expect(400);
    await get(s, '/inventory/report', outsider.owner).expect(403);
  });

  it('records walk-in sales as stock going out, with who did it', async () => {
    const s = await fx.store();
    const p = await fx.product(s.merchantId, { name: 'Itlog', stock: 30 });
    await stock(s, p.id, { mode: 'adjust', quantity: 6, reason: 'walk_in' }).expect(400);
    await stock(s, p.id, { mode: 'set', quantity: 6, reason: 'walk_in' }).expect(400);
    await stock(s, p.id, { mode: 'adjust', quantity: -6, reason: 'walk_in' }).expect(200);
    const moves = (await get(s, '/inventory/movements').expect(200))
      .body as CursorPage<StockMovement>;
    expect(moves.items).toMatchObject([
      { productName: 'Itlog', delta: -6, reason: 'walk_in', actorName: 'Owner', orderCode: null },
    ]);
  });
});

describe('sales forecast', () => {
  const sell = (
    s: Store,
    productId: string,
    quantity: number,
    placedAt: Date,
    o: { status?: 'delivered' | 'cancelled'; scheduledFor?: Date } = {},
  ) =>
    db().order.create({
      data: {
        code: `T-${randomUUID().slice(0, 8)}`,
        merchantId: s.merchantId,
        status: o.status ?? 'delivered',
        paymentMethod: 'cod',
        subtotalCentavos: 100n,
        totalCentavos: 100n,
        placedAt,
        scheduledFor: o.scheduledFor ?? null,
        items: {
          create: {
            productId,
            name: 'Item',
            quantity,
            unitPriceCentavos: 100n,
            lineTotalCentavos: 100n,
          },
        },
      },
    });
  const oldProduct = async (s: Store, name: string) => {
    const p = await fx.product(s.merchantId, { name, stock: 50 });
    await db().product.update({ where: { id: p.id }, data: { createdAt: noon(90) } });
    return p;
  };
  const listed = async (s: Store, q = '') =>
    ((await get(s, `/inventory${q}`).expect(200)).body as CursorPage<InventoryItem>).items;

  // Tomorrow's weekday was 6, 13, 20 and 27 days ago.
  it('averages tomorrow’s weekday over four weeks, app and walk-in sales together', async () => {
    const s = await fx.store();
    const p = await oldProduct(s, 'Lechon manok');
    const quiet = await oldProduct(s, 'Suka');
    await sell(s, quiet.id, 1, noon(28));
    await sell(s, p.id, 40, noon(27));
    await sell(s, p.id, 30, noon(13));
    // Ordered earlier for that day: counts on the day it is for.
    await sell(s, p.id, 50, noon(8), { scheduledFor: noon(6) });
    await db().inventoryMovement.create({
      data: {
        merchantId: s.merchantId,
        productId: p.id,
        delta: -35,
        reason: 'walk_in',
        createdAt: noon(6),
      },
    });
    // None of these count: cancelled, another weekday, before the window.
    await sell(s, p.id, 500, noon(6), { status: 'cancelled' });
    await sell(s, p.id, 500, noon(3));
    await sell(s, p.id, 500, noon(34));

    await rebuildForecasts(db());
    const items = await listed(s);
    // (40 + 0 + 30 + 85) / 4 = 38.75
    expect(items.find((i) => i.productId === p.id)?.forecastTomorrow).toEqual({
      quantity: 39,
      weeks: 4,
    });
    expect(items.find((i) => i.productId === quiet.id)?.forecastTomorrow).toBeNull();
    expect(await listed(s, '?q=lechon')).toHaveLength(1);
  });

  it('averages a new store over the weeks it has been selling', async () => {
    const s = await fx.store();
    const p = await oldProduct(s, 'Puto');
    await sell(s, p.id, 10, noon(13));
    await sell(s, p.id, 20, noon(6));
    await rebuildForecasts(db());
    expect((await listed(s))[0]?.forecastTomorrow).toEqual({ quantity: 15, weeks: 2 });
  });

  it('drops a forecast once its sales leave the window', async () => {
    const s = await fx.store();
    const p = await oldProduct(s, 'Bibingka');
    await sell(s, p.id, 10, noon(6));
    await rebuildForecasts(db());
    expect(await db().inventoryForecast.count({ where: { productId: p.id } })).toBe(1);
    expect(await db().inventoryForecast.findFirst({ where: { productId: p.id } })).toMatchObject({
      weekday: toManilaParts(noon(6)).dayOfWeek,
    });
    await rebuildForecasts(db(), addManilaDays(new Date(), 60));
    expect(await db().inventoryForecast.count({ where: { productId: p.id } })).toBe(0);
  });
});

describe('wholesale orders', () => {
  it('are marked by the server, can be listed apart, and print a delivery receipt', async () => {
    const s = await fx.store({ businessType: 'supplier' });
    const rice = await fx.product(s.merchantId, {
      name: 'Bigas 25kg',
      price: 5_000,
      wholesale: [{ minQty: 10, price: 4_000 }],
    });
    const buyerStore = await fx.store({ verified: true });
    const retail = await fx.customer();
    const { label, recipientName, phone, line1, barangay, city, province, lat, lng } =
      await db().address.findUniqueOrThrow({ where: { id: retail.addressId } });
    const place = { label, recipientName, phone, line1, barangay, city, province, lat, lng };
    const own = await db().address.create({ data: { ...place, userId: buyerStore.ownerId } });

    const buy = async (token: string, addressId: string) => {
      const cart = (
        await api()
          .post('/v1/carts/items')
          .set(bearer(token))
          .send({ merchantId: s.merchantId, productId: rice.id, quantity: 10 })
          .expect(200)
      ).body as Cart;
      const res = await api()
        .post('/v1/orders')
        .set(bearer(token))
        .set('Idempotency-Key', randomUUID())
        .send({ cartId: cart.id, addressId, paymentMethod: 'cod' })
        .expect(201);
      return res.body as Order;
    };
    const bulk = await buy(buyerStore.ownerAsBuyer, own.id);
    const plain = await buy(retail.token, retail.addressId);
    expect([bulk.type, plain.type]).toEqual(['wholesale', 'regular']);

    const list = (await get(s, '/orders?type=wholesale').expect(200))
      .body as CursorPage<MerchantOrder>;
    expect(list.items.map((o) => o.id)).toEqual([bulk.id]);

    const receipt = (id: string, token = s.owner) =>
      get(s, `/orders/${id}/delivery-receipt`, token).buffer(true).parse(binary);
    await receipt(bulk.id).expect(409);
    for (const o of [bulk, plain]) {
      await api()
        .post(`${s.base}/orders/${o.id}/accept`)
        .set(bearer(s.owner))
        .send({ version: o.version })
        .expect(200);
    }
    await receipt(plain.id).expect(409);
    await receipt(bulk.id, s.kitchen).expect(403);
    await receipt(bulk.id, buyerStore.owner).expect(403);

    const res = await receipt(bulk.id).expect(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toContain(`delivery-receipt-${bulk.code}.pdf`);
    const text = pdfText(res.body as Buffer);
    for (const part of [bulk.code, 'Bigas 25kg', '40.00', '400.00', 'To collect on delivery']) {
      expect(text).toContain(part);
    }

    // A long order runs over several pages without losing lines or blank pages.
    const full = list.items[0] as MerchantOrder;
    const line = full.items[0] as MerchantOrder['items'][number];
    const long = await renderDeliveryReceipt(
      {
        ...full,
        items: Array.from({ length: 90 }, (_, i) => ({ ...line, name: `Item no. ${i + 1}.` })),
      },
      { name: 'Aling Niña 🍜', address: 'Butuan City', phone: '+639171234567' },
    );
    const longText = pdfText(long);
    for (let i = 1; i <= 90; i++) expect(longText).toContain(`Item no. ${i}.`);
    expect(longText).toContain('Page 3 of 3');
    expect(longText).not.toContain('Page 4');
  });
});

function binary(res: request.Response, done: (err: Error | null, body: Buffer) => void) {
  const chunks: Buffer[] = [];
  const stream = res as unknown as NodeJS.ReadableStream;
  stream.on('data', (c: Buffer) => chunks.push(Buffer.from(c)));
  stream.on('end', () => done(null, Buffer.concat(chunks)));
}
