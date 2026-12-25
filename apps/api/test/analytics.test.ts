import { randomUUID } from 'node:crypto';
import {
  addManilaDays,
  manilaDateKey,
  manilaWallTimeToUtc,
  type MerchantAnalytics,
  type PriceComparison,
  startOfManilaDay,
  toManilaParts,
} from '@ebalangay/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Prisma } from '../src/generated/prisma/client.js';
import { bearer, fixtures } from './fixtures.js';
import { buildTestApp } from './helpers.js';
import { pdfText } from './pdf-text.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
let ctx: Ctx;
const fx = fixtures(() => ctx);
const db = () => ctx.app.db;
const api = () => request(ctx.app.server);
type Store = Awaited<ReturnType<typeof fx.store>>;

const MIN = 60_000;
const today = startOfManilaDay(new Date());
/** Manila day `n` days before today, as YYYY-MM-DD. */
const dayKey = (n: number) => manilaDateKey(addManilaDays(today, -n));
/** Manila wall time `n` days before today. */
const at = (n: number, time: string) => manilaWallTimeToUtc(dayKey(n), time);

const get = (s: Store, path: string, token = s.owner) =>
  api().get(`${s.base}${path}`).set(bearer(token));

interface Line {
  productId?: string | null;
  name: string;
  quantity: number;
  lineTotal: number;
  unit?: number;
  original?: number;
  discountId?: string;
  flashSaleEventId?: string;
}

async function order(
  s: Store,
  customerId: string | null,
  placedAt: Date,
  data: Partial<Prisma.OrderUncheckedCreateInput> & { prepMinutes?: number; lines?: Line[] } = {},
) {
  const { prepMinutes, lines = [], ...rest } = data;
  const o = await fx.pastOrder(s.merchantId, customerId ?? '', {
    placedAt,
    confirmedAt: placedAt,
    ...(prepMinutes === undefined
      ? {}
      : { readyAt: new Date(placedAt.getTime() + prepMinutes * MIN) }),
    ...rest,
    ...(customerId ? {} : { customerId: null }),
  });
  for (const l of lines) {
    await db().orderItem.create({
      data: {
        orderId: o.id,
        productId: l.productId ?? null,
        name: l.name,
        quantity: l.quantity,
        unitPriceCentavos: BigInt(l.unit ?? Math.round(l.lineTotal / l.quantity)),
        originalUnitPriceCentavos: l.original === undefined ? null : BigInt(l.original),
        lineTotalCentavos: BigInt(l.lineTotal),
        discountId: l.discountId ?? null,
        flashSaleEventId: l.flashSaleEventId ?? null,
      },
    });
  }
  return o;
}

beforeAll(async () => {
  ctx = await buildTestApp({ env: { RATE_LIMIT_ENABLED: 'false' } });
  await fx.zone();
});
afterAll(async () => {
  await ctx.close();
});

describe('merchant analytics dashboard', () => {
  it('adds up a range and the period before it, matching a direct SQL check', async () => {
    const s = await fx.store();
    const [c1, c2, c3] = await Promise.all([fx.user(), fx.user(), fx.user()]);
    const a = await fx.product(s.merchantId, { name: 'Adobo' });
    const b = await fx.product(s.merchantId, { name: 'Bigas' });

    // c1 first bought long before, so returns in the range.
    await order(s, c1.id, at(20, '12:00'));
    await order(s, c1.id, at(10, '12:00'), {
      subtotalCentavos: 10_000n,
      prepMinutes: 10,
      lines: [
        { productId: a.id, name: 'Adobo', quantity: 2, lineTotal: 6_000 },
        { productId: b.id, name: 'Bigas', quantity: 1, lineTotal: 4_000 },
      ],
    });
    await order(s, c2.id, at(8, '09:00'), {
      subtotalCentavos: 45_000n,
      prepMinutes: 20,
      lines: [
        { productId: a.id, name: 'Adobo', quantity: 5, lineTotal: 15_000 },
        // The product was deleted since: it groups by the name it sold under.
        { productId: null, name: 'Old Item', quantity: 1, lineTotal: 30_000 },
      ],
    });
    await order(s, c3.id, at(8, '09:30'), { status: 'cancelled', subtotalCentavos: 7_000n });
    await order(s, c3.id, at(4, '23:30'), { status: 'failed', subtotalCentavos: 8_000n });
    await order(s, c2.id, at(5, '12:00'), {
      type: 'wholesale',
      subtotalCentavos: 50_000n,
      lines: [{ productId: b.id, name: 'Bigas', quantity: 10, lineTotal: 50_000 }],
    });
    // 10 minutes after the range ends, Manila time.
    await order(s, c1.id, at(3, '00:10'), { subtotalCentavos: 99_999n });
    // The previous period.
    await order(s, c3.id, at(11, '12:00'), { subtotalCentavos: 30_000n });

    const from = dayKey(10);
    const to = dayKey(4);
    const r = (await get(s, `/analytics?from=${from}&to=${to}`).expect(200))
      .body as MerchantAnalytics;

    expect(r.range).toEqual({
      from,
      to,
      granularity: 'day',
      previousFrom: dayKey(17),
      previousTo: dayKey(11),
    });
    expect(r.totals).toEqual({
      revenueCentavos: 105_000,
      orders: 5,
      deliveredOrders: 3,
      cancelledOrders: 2,
      averageOrderCentavos: 35_000,
      cancellationRateBps: 4_000,
    });
    expect(r.previousTotals).toMatchObject({ revenueCentavos: 30_000, orders: 1 });
    expect(r.wholesale).toEqual({
      revenueCentavos: 50_000,
      deliveredOrders: 1,
      previousRevenueCentavos: 0,
    });
    expect(r.customers).toEqual({ new: 1, returning: 1 });
    expect(r.previousCustomers).toEqual({ new: 1, returning: 0 });
    expect(r.prepTime).toEqual({ averageMinutes: 15, previousAverageMinutes: null });

    expect(r.series.map((p) => p.bucket)).toEqual([10, 9, 8, 7, 6, 5, 4].map(dayKey));
    expect(r.series.find((p) => p.bucket === dayKey(8))).toEqual({
      bucket: dayKey(8),
      revenueCentavos: 45_000,
      orders: 2,
      deliveredOrders: 1,
      averagePrepMinutes: 20,
    });
    expect(r.series.find((p) => p.bucket === dayKey(7))).toMatchObject({
      orders: 0,
      averagePrepMinutes: null,
    });
    expect(r.previousSeries).toHaveLength(7);

    const weekday = toManilaParts(at(8, '09:00')).dayOfWeek;
    expect(r.peakHours).toContainEqual({ weekday, hour: 9, orders: 2 });
    expect(r.peakHours.reduce((n, c) => n + c.orders, 0)).toBe(5);

    expect(r.topProducts.byQuantity.map((p) => [p.name, p.quantity])).toEqual([
      ['Bigas', 11],
      ['Adobo', 7],
      ['Old Item', 1],
    ]);
    expect(r.topProducts.byRevenue.map((p) => [p.productId, p.revenueCentavos])).toEqual([
      [b.id, 54_000],
      [null, 30_000],
      [a.id, 21_000],
    ]);

    // The acceptance check: the same numbers straight from the orders table.
    const [sql] = await db().$queryRaw<
      { orders: number; delivered: number; cancelled: number; revenue: bigint }[]
    >`
      SELECT count(*)::int AS orders,
        count(*) FILTER (WHERE status = 'delivered')::int AS delivered,
        count(*) FILTER (WHERE status IN ('cancelled', 'failed'))::int AS cancelled,
        coalesce(sum(subtotal_centavos) FILTER (WHERE status = 'delivered'), 0)::bigint AS revenue
      FROM orders
      WHERE merchant_id = ${s.merchantId}::uuid
        AND (placed_at AT TIME ZONE 'Asia/Manila')::date BETWEEN ${from}::date AND ${to}::date`;
    expect(sql).toEqual({
      orders: r.totals.orders,
      delivered: r.totals.deliveredOrders,
      cancelled: r.totals.cancelledOrders,
      revenue: BigInt(r.totals.revenueCentavos),
    });
    expect(r.series.reduce((n, p) => n + p.revenueCentavos, 0)).toBe(r.totals.revenueCentavos);
  });

  it('compares today with yesterday and the same day last week', async () => {
    const s = await fx.store();
    const c = await fx.user();
    await order(s, c.id, at(0, '00:30'), { subtotalCentavos: 5_000n });
    await order(s, c.id, at(1, '00:30'), { subtotalCentavos: 3_000n });
    await order(s, c.id, at(7, '00:30'), { status: 'cancelled' });

    const r = (await get(s, '/analytics').expect(200)).body as MerchantAnalytics;
    expect(r.today.date).toBe(dayKey(0));
    expect(r.today.today).toMatchObject({ revenueCentavos: 5_000, orders: 1 });
    expect(r.today.yesterday).toMatchObject({
      revenueCentavos: 3_000,
      averageOrderCentavos: 3_000,
    });
    expect(r.today.sameDayLastWeek).toMatchObject({
      orders: 1,
      cancelledOrders: 1,
      cancellationRateBps: 10_000,
      averageOrderCentavos: 0,
    });
    // The default range is the last 30 days, today included.
    expect(r.range).toMatchObject({ from: dayKey(29), to: dayKey(0) });
    expect(r.series).toHaveLength(30);
    expect(r.totals.orders).toBe(3);
  });

  it('buckets by Monday weeks and calendar months', async () => {
    const s = await fx.store();
    const weeks = (
      (await get(s, `/analytics?from=${dayKey(40)}&to=${dayKey(0)}&granularity=week`).expect(200))
        .body as MerchantAnalytics
    ).series;
    for (const p of weeks) expect(toManilaParts(manilaWallTimeToUtc(p.bucket)).dayOfWeek).toBe(1);
    expect(weeks.length).toBeGreaterThanOrEqual(6);

    const months = (
      (await get(s, `/analytics?from=${dayKey(90)}&to=${dayKey(0)}&granularity=month`).expect(200))
        .body as MerchantAnalytics
    ).series;
    for (const p of months) expect(p.bucket.endsWith('-01')).toBe(true);
    expect(months.at(-1)?.bucket).toBe(`${dayKey(0).slice(0, 7)}-01`);
  });

  it("reports the store's discounts, vouchers and flash sales", async () => {
    const s = await fx.store();
    const c = await fx.user();
    const p = await fx.product(s.merchantId, { name: 'Pancit' });
    const window = { startsAt: at(30, '00:00'), endsAt: at(0, '23:59') };
    const discount = await db().discount.create({
      data: {
        merchantId: s.merchantId,
        name: 'Lunch 10%',
        scope: 'store',
        percentBps: 1_000,
        ...window,
      },
    });
    const flash = await db().flashSaleEvent.create({
      data: { merchantId: s.merchantId, name: 'Payday sale', ...window },
    });
    const voucher = await db().voucher.create({
      data: {
        code: `AN${randomUUID().slice(0, 8).toUpperCase()}`,
        title: 'Store voucher',
        discountType: 'fixed',
        amountCentavos: 2_000n,
        funding: 'merchant',
        merchantId: s.merchantId,
        ...window,
      },
    });

    await order(s, c.id, at(2, '12:00'), {
      subtotalCentavos: 18_000n,
      lines: [
        {
          productId: p.id,
          name: 'Pancit',
          quantity: 2,
          lineTotal: 18_000,
          unit: 9_000,
          original: 10_000,
          discountId: discount.id,
        },
      ],
    });
    await order(s, c.id, at(2, '13:00'), {
      subtotalCentavos: 8_000n,
      lines: [
        {
          productId: p.id,
          name: 'Pancit',
          quantity: 1,
          lineTotal: 8_000,
          unit: 8_000,
          original: 10_000,
          flashSaleEventId: flash.id,
        },
      ],
    });
    const vo = await order(s, c.id, at(1, '12:00'), {
      subtotalCentavos: 25_000n,
      voucherId: voucher.id,
      discountCentavos: 2_000n,
    });
    await db().voucherRedemption.create({
      data: { voucherId: voucher.id, userId: c.id, orderId: vo.id, discountCentavos: 2_000n },
    });
    // Cancelled orders don't count.
    await order(s, c.id, at(1, '13:00'), {
      status: 'cancelled',
      subtotalCentavos: 9_000n,
      lines: [
        {
          name: 'Pancit',
          quantity: 1,
          lineTotal: 9_000,
          original: 10_000,
          discountId: discount.id,
        },
      ],
    });

    const r = (await get(s, '/analytics').expect(200)).body as MerchantAnalytics;
    expect(r.promos).toEqual([
      {
        kind: 'voucher',
        id: voucher.id,
        name: voucher.code,
        orders: 1,
        discountCentavos: 2_000,
        revenueCentavos: 25_000,
      },
      {
        kind: 'discount',
        id: discount.id,
        name: 'Lunch 10%',
        orders: 1,
        discountCentavos: 2_000,
        revenueCentavos: 18_000,
      },
      {
        kind: 'flash_sale',
        id: flash.id,
        name: 'Payday sale',
        orders: 1,
        discountCentavos: 2_000,
        revenueCentavos: 8_000,
      },
    ]);
  });

  it('needs analytics.view at this store and a sensible range', async () => {
    const s = await fx.store();
    const other = await fx.store();
    await get(s, '/analytics', s.kitchen).expect(403);
    await get(s, '/analytics', other.owner).expect(403);
    await get(s, '/analytics/export', s.kitchen).expect(403);
    await get(s, `/analytics/price-comparison?productIds=${randomUUID()}`, s.kitchen).expect(403);
    await api().get(`${s.base}/analytics`).expect(401);

    await get(s, `/analytics?from=${dayKey(1)}&to=${dayKey(2)}`).expect(400);
    await get(s, `/analytics?from=${dayKey(400)}&to=${dayKey(0)}`).expect(400);
    await get(s, `/analytics?from=${dayKey(-2)}`).expect(400);
    await get(s, '/analytics?from=2026-02-31&to=2026-03-02').expect(400);
    await get(s, '/analytics?granularity=year').expect(400);
  });

  it('exports the dashboard as CSV and PDF', async () => {
    const s = await fx.store();
    const c = await fx.user();
    await order(s, c.id, at(1, '12:00'), {
      subtotalCentavos: 12_345n,
      lines: [{ name: 'Lechon Kawali', quantity: 1, lineTotal: 12_345 }],
    });
    const q = `from=${dayKey(6)}&to=${dayKey(0)}`;

    const csv = await get(s, `/analytics/export?${q}`).expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.headers['content-disposition']).toContain(
      `analytics-${dayKey(6)}-to-${dayKey(0)}.csv`,
    );
    expect(csv.text).toContain('Sales analytics');
    expect(csv.text).toContain('Item sales,123.45,0.00');
    expect(csv.text).toContain('Lechon Kawali,1,123.45');
    expect(csv.text).toContain(`${dayKey(1)},1,1,123.45,`);

    const pdf = await get(s, `/analytics/export?${q}&format=pdf`).expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    const text = pdfText(pdf.body as Buffer);
    for (const part of ['Sales analytics', s.merchant.name, '123.45', 'Lechon Kawali']) {
      expect(text).toContain(part);
    }
  });
});

describe('price comparison', () => {
  it('shows min, median and max only when five other stores in the city sell something similar', async () => {
    const city = `City ${randomUUID().slice(0, 8)}`;
    const shop = async (status: 'active' | 'suspended' = 'active', where = city) => {
      const s = await fx.store();
      await db().merchant.update({ where: { id: s.merchantId }, data: { city: where, status } });
      return s;
    };
    const me = await shop();
    const mine = await fx.product(me.merchantId, { name: 'Chicken Adobo Rice', price: 14_000 });
    const lonely = await fx.product(me.merchantId, { name: 'Zzyzx Qwerty Plinth', price: 5_000 });

    const prices = [10_000, 12_000, 15_000, 18_000];
    for (const price of prices) {
      const s = await shop();
      await fx.product(s.merchantId, { name: 'Chicken Adobo Rice', price });
    }
    // Not counted: a suspended store, another city, an archived item.
    await fx.product((await shop('suspended')).merchantId, {
      name: 'Chicken Adobo Rice',
      price: 1,
    });
    await fx.product((await shop('active', 'Elsewhere')).merchantId, {
      name: 'Chicken Adobo Rice',
      price: 1,
    });
    const archived = await fx.product((await shop()).merchantId, {
      name: 'Chicken Adobo Rice',
      price: 1,
    });
    await db().product.update({ where: { id: archived.id }, data: { archivedAt: new Date() } });

    const ask = async (ids: string[]) =>
      (
        (await get(me, `/analytics/price-comparison?productIds=${ids.join(',')}`).expect(200))
          .body as PriceComparison
      ).items;

    expect(await ask([mine.id])).toEqual([
      {
        productId: mine.id,
        name: 'Chicken Adobo Rice',
        yourPriceCentavos: 14_000,
        stores: null,
        minCentavos: null,
        medianCentavos: null,
        maxCentavos: null,
      },
    ]);

    // The fifth store has two matches; only its closest one counts.
    const fifth = await shop();
    await fx.product(fifth.merchantId, { name: 'Chicken Adobo Rice Bowl', price: 20_000 });
    await fx.product(fifth.merchantId, { name: 'Chicken Adobo Rice', price: 30_000 });

    const someoneElse = await fx.product(fifth.merchantId, { name: 'Other' });
    const items = await ask([lonely.id, mine.id, someoneElse.id, mine.id]);
    expect(items).toEqual([
      expect.objectContaining({ productId: lonely.id, stores: null }),
      {
        productId: mine.id,
        name: 'Chicken Adobo Rice',
        yourPriceCentavos: 14_000,
        stores: 5,
        minCentavos: 10_000,
        medianCentavos: 15_000,
        maxCentavos: 30_000,
      },
    ]);

    await get(me, '/analytics/price-comparison').expect(400);
    await get(me, '/analytics/price-comparison?productIds=nope').expect(400);
  });
});
