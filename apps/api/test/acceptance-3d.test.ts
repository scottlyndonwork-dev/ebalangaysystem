/**
 * Phase 3D acceptance. (1) The analytics dashboard matches numbers worked out by hand: about 75
 * days of seed-like order history are generated from a fixed seed, then every section of the
 * dashboard is checked against a plain-JS recount and against direct SQL. (2) A settlement built
 * from real order flows (rider deliveries, a store-funded refund, Cancellation Protection) agrees
 * with the ledger, column by column, on the API and on the statement PDF.
 */
import { randomUUID } from 'node:crypto';
import {
  addManilaDays,
  type AdminRefund,
  type AnalyticsKpi,
  type AnalyticsPromo,
  type AnalyticsSeriesPoint,
  type AnalyticsTopProduct,
  type MerchantAnalytics,
  type MerchantSettlement,
  manilaDateKey,
  manilaWallTimeToUtc,
  type PayoutAccount,
  type RiderJob,
  type SettlementItem,
  startOfManilaDay,
  toManilaParts,
} from '@ebalangay/shared';
import { getServerT } from '@ebalangay/i18n/server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pesos } from '../src/lib/csv.js';
import { pdfMoney } from '../src/lib/pdf.js';
import { ownerAccount } from '../src/modules/ledger/accounts.js';
import { journalIdFor } from '../src/modules/ledger/journal.js';
import { orderClosedKey } from '../src/modules/ledger/order-postings.js';
import { verifyLedger } from '../src/modules/ledger/verify.js';
import { transitionOrder } from '../src/modules/orders/transitions.js';
import { settleMerchant } from '../src/modules/settlements/service.js';
import { dispatchKit, proofPhoto } from './dispatch-kit.js';
import { bearer, fixtures, must } from './fixtures.js';
import { buildTestApp, randomPhone } from './helpers.js';
import { pdfText } from './pdf-text.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
let ctx: Ctx;
let zoneId = '';
let admin = '';
const fx = fixtures(() => ctx);
const kit = dispatchKit(
  () => ctx,
  fx,
  () => zoneId,
);
const db = () => ctx.app.db;
const api = () => request(ctx.app.server);
type Store = Awaited<ReturnType<typeof fx.store>>;

const MIN = 60_000;
const HOUR = 60 * MIN;
const ADMIN_IP = '10.9.9.9';

beforeAll(async () => {
  ctx = await buildTestApp({ env: { RATE_LIMIT_ENABLED: 'false' } });
  admin = fx.tokenFor((await fx.user(['admin'])).id, ['admin'], 'admin-web');
  zoneId = (await fx.zone()).id;
});
afterAll(async () => {
  if (zoneId) await db().zone.update({ where: { id: zoneId }, data: { isActive: false } });
  await ctx?.close();
});

// ---------------------------------------------------------------------------------------------
// 1. Dashboard numbers
// ---------------------------------------------------------------------------------------------

/** mulberry32: the same history on every run. */
function prng(seed: number) {
  let a = seed;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  return {
    next,
    int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)] as T,
  };
}

interface GenLine {
  productId: string | null;
  name: string;
  quantity: number;
  unit: number;
  original: number | null;
  discountId: string | null;
  removed: boolean;
}
interface GenOrder {
  id: string;
  customerId: string | null;
  status: 'delivered' | 'cancelled' | 'failed' | 'placed';
  type: 'regular' | 'wholesale';
  placedAt: Date;
  prepMinutes: number | null;
  lines: GenLine[];
  subtotal: number;
}

const HISTORY_DAYS = 75;

async function seedHistory(s: Store) {
  const r = prng(20_261_225);
  const customers = await Promise.all(Array.from({ length: 12 }, () => fx.user()));
  const names = [
    'Adobo',
    'Bibingka',
    'Calamansi Juice',
    'Dinuguan',
    'Ensaymada',
    'Fishball',
    'Ginataan',
    'Halo-halo',
    'Inasal',
    'Kape',
    'Lumpia',
    'Mami',
  ];
  const products = [];
  for (const [i, name] of names.entries()) {
    products.push(await fx.product(s.merchantId, { name, price: 3_000 + i * 1_500 }));
  }
  const discount = await db().discount.create({
    data: {
      merchantId: s.merchantId,
      name: 'Suki 10%',
      scope: 'store',
      percentBps: 1_000,
      startsAt: manilaWallTimeToUtc(manilaDateKey(addManilaDays(new Date(), -HISTORY_DAYS))),
      endsAt: addManilaDays(new Date(), 1),
    },
  });

  const now = new Date();
  const todayStart = startOfManilaDay(now);
  const orders: GenOrder[] = [];
  for (let n = HISTORY_DAYS - 1; n >= 0; n--) {
    const dayStart = addManilaDays(todayStart, -n);
    const count = r.int(0, 5);
    for (let k = 0; k < count; k++) {
      // Today only up to now; other days anywhere in the 24 hours.
      const span = n === 0 ? now.getTime() - dayStart.getTime() : 24 * HOUR;
      const placedAt = new Date(dayStart.getTime() + Math.floor(r.next() * span));
      const roll = r.next();
      const status =
        n === 0 && roll > 0.9
          ? 'placed'
          : roll < 0.75
            ? 'delivered'
            : roll < 0.88
              ? 'cancelled'
              : roll < 0.95
                ? 'failed'
                : 'delivered';
      const lines: GenLine[] = [];
      for (let l = r.int(1, 3); l > 0; l--) {
        const quantity = r.int(1, 4);
        if (r.next() < 0.06) {
          // A product deleted since: it groups by the name it sold under.
          lines.push({
            productId: null,
            name: 'Lumang Item',
            quantity,
            unit: 5_000,
            original: null,
            discountId: null,
            removed: false,
          });
          continue;
        }
        const p = r.pick(products);
        const price = Number(p.basePriceCentavos);
        const discounted = r.next() < 0.2;
        lines.push({
          productId: p.id,
          name: p.name,
          quantity,
          unit: discounted ? Math.round(price * 0.9) : price,
          original: discounted ? price : null,
          discountId: discounted ? discount.id : null,
          // Taken out by the store after placing: never counted.
          removed: r.next() < 0.05,
        });
      }
      orders.push({
        id: randomUUID(),
        customerId: r.next() < 0.05 ? null : r.pick(customers).id,
        status,
        type: r.next() < 0.1 ? 'wholesale' : 'regular',
        placedAt,
        prepMinutes: r.next() < 0.7 && status !== 'placed' ? r.int(5, 40) : null,
        lines,
        subtotal: lines.reduce((t, l) => t + (l.removed ? 0 : l.unit * l.quantity), 0),
      });
    }
  }

  await db().order.createMany({
    data: orders.map((o) => ({
      id: o.id,
      code: `AC-${o.id.slice(0, 12)}`,
      merchantId: s.merchantId,
      customerId: o.customerId,
      status: o.status,
      type: o.type,
      paymentMethod: 'cod',
      addressSnapshot: {},
      subtotalCentavos: BigInt(o.subtotal),
      deliveryFeeCentavos: 4_900n,
      totalCentavos: BigInt(o.subtotal + 4_900),
      placedAt: o.placedAt,
      confirmedAt: o.status === 'placed' ? null : o.placedAt,
      readyAt: o.prepMinutes === null ? null : new Date(o.placedAt.getTime() + o.prepMinutes * MIN),
      deliveredAt: o.status === 'delivered' ? new Date(o.placedAt.getTime() + 50 * MIN) : null,
    })),
  });
  await db().orderItem.createMany({
    data: orders.flatMap((o) =>
      o.lines.map((l) => ({
        orderId: o.id,
        productId: l.productId,
        name: l.name,
        quantity: l.quantity,
        unitPriceCentavos: BigInt(l.unit),
        originalUnitPriceCentavos: l.original === null ? null : BigInt(l.original),
        lineTotalCentavos: BigInt(l.unit * l.quantity),
        discountId: l.discountId,
        removedAt: l.removed ? o.placedAt : null,
      })),
    ),
  });
  // Renamed since: the dashboard shows the current name.
  const kape = must(products.find((p) => p.name === 'Kape'));
  await db().product.update({ where: { id: kape.id }, data: { name: 'Kapeng Barako' } });
  const currentName = new Map(products.map((p) => [p.id, p.name]));
  currentName.set(kape.id, 'Kapeng Barako');
  return { orders, currentName, discount };
}

type History = Awaited<ReturnType<typeof seedHistory>>;

const dayOf = (d: Date) => manilaDateKey(d);
const shiftDay = (key: string, days: number) =>
  manilaDateKey(addManilaDays(manilaWallTimeToUtc(key), days));
const daysBetween = (from: string, to: string) => {
  const out: string[] = [];
  for (let k = from; k <= to; k = shiftDay(k, 1)) out.push(k);
  return out;
};
const weekOf = (key: string) => {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};
const round1 = (n: number) => Math.round(n * 10) / 10;
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** The whole dashboard recounted from the generated rows, without SQL. */
function recount(
  h: History,
  from: string,
  to: string,
  granularity: 'day' | 'week' | 'month',
  today: string,
): MerchantAnalytics {
  const len = daysBetween(from, to).length;
  const prevTo = shiftDay(from, -1);
  const prevFrom = shiftDay(from, -len);
  const within = (a: string, b: string) =>
    h.orders.filter((o) => dayOf(o.placedAt) >= a && dayOf(o.placedAt) <= b);
  const delivered = (os: GenOrder[]) => os.filter((o) => o.status === 'delivered');

  const kpi = (a: string, b: string): AnalyticsKpi => {
    const os = within(a, b);
    const d = delivered(os);
    const cancelled = os.filter((o) => o.status === 'cancelled' || o.status === 'failed').length;
    const revenue = d.reduce((t, o) => t + o.subtotal, 0);
    return {
      revenueCentavos: revenue,
      orders: os.length,
      deliveredOrders: d.length,
      cancelledOrders: cancelled,
      averageOrderCentavos: d.length ? Math.round(revenue / d.length) : 0,
      cancellationRateBps: os.length ? Math.round((cancelled * 10_000) / os.length) : 0,
    };
  };

  const bucketOf = (key: string) =>
    granularity === 'day' ? key : granularity === 'week' ? weekOf(key) : `${key.slice(0, 7)}-01`;
  const series = (a: string, b: string) => {
    const buckets = [...new Set(daysBetween(a, b).map(bucketOf))];
    const os = within(a, b);
    const points: AnalyticsSeriesPoint[] = buckets.map((bucket) => {
      const inB = os.filter((o) => bucketOf(dayOf(o.placedAt)) === bucket);
      const preps = inB.flatMap((o) => (o.prepMinutes === null ? [] : [o.prepMinutes]));
      const p = avg(preps);
      return {
        bucket,
        revenueCentavos: delivered(inB).reduce((t, o) => t + o.subtotal, 0),
        orders: inB.length,
        deliveredOrders: delivered(inB).length,
        averagePrepMinutes: p === null ? null : round1(p),
      };
    });
    const all = avg(os.flatMap((o) => (o.prepMinutes === null ? [] : [o.prepMinutes])));
    return { points, prep: all === null ? null : round1(all) };
  };

  const customers = (a: string, b: string) => {
    const firsts = new Map<string, { first: string; last: string }>();
    for (const o of delivered(h.orders)) {
      const d = dayOf(o.placedAt);
      if (!o.customerId || d > b) continue;
      const c = firsts.get(o.customerId) ?? { first: d, last: d };
      firsts.set(o.customerId, {
        first: d < c.first ? d : c.first,
        last: d > c.last ? d : c.last,
      });
    }
    const active = [...firsts.values()].filter((c) => c.last >= a);
    return {
      new: active.filter((c) => c.first >= a).length,
      returning: active.filter((c) => c.first < a).length,
    };
  };

  const lines = delivered(within(from, to)).flatMap((o) =>
    o.lines.filter((l) => !l.removed).map((l) => ({ ...l, orderId: o.id })),
  );
  const byProduct = new Map<string, AnalyticsTopProduct>();
  for (const l of lines) {
    const key = l.productId ?? `name:${l.name}`;
    const p = byProduct.get(key) ?? {
      productId: l.productId,
      name: l.productId ? must(h.currentName.get(l.productId)) : l.name,
      quantity: 0,
      revenueCentavos: 0,
    };
    p.quantity += l.quantity;
    p.revenueCentavos += l.unit * l.quantity;
    byProduct.set(key, p);
  }
  const byName = (a: AnalyticsTopProduct, b: AnalyticsTopProduct) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  const top = (cmp: (a: AnalyticsTopProduct, b: AnalyticsTopProduct) => number) =>
    [...byProduct.values()].sort((a, b) => cmp(a, b) || byName(a, b)).slice(0, 10);

  const promoLines = lines.filter((l) => l.discountId);
  const promos: AnalyticsPromo[] = promoLines.length
    ? [
        {
          kind: 'discount',
          id: h.discount.id,
          name: h.discount.name,
          orders: new Set(promoLines.map((l) => l.orderId)).size,
          discountCentavos: promoLines.reduce(
            (t, l) => t + (must(l.original) - l.unit) * l.quantity,
            0,
          ),
          revenueCentavos: promoLines.reduce((t, l) => t + l.unit * l.quantity, 0),
        },
      ]
    : [];

  const peak = new Map<string, { weekday: number; hour: number; orders: number }>();
  for (const o of within(from, to)) {
    const { dayOfWeek, hour } = toManilaParts(o.placedAt);
    const c = peak.get(`${dayOfWeek}:${hour}`) ?? { weekday: dayOfWeek, hour, orders: 0 };
    c.orders += 1;
    peak.set(`${dayOfWeek}:${hour}`, c);
  }

  const wholesaleRevenue = (a: string, b: string) =>
    delivered(within(a, b).filter((o) => o.type === 'wholesale'));
  const cur = series(from, to);
  const prev = series(prevFrom, prevTo);
  return {
    range: { from, to, granularity, previousFrom: prevFrom, previousTo: prevTo },
    today: {
      date: today,
      today: kpi(today, today),
      yesterday: kpi(shiftDay(today, -1), shiftDay(today, -1)),
      sameDayLastWeek: kpi(shiftDay(today, -7), shiftDay(today, -7)),
    },
    totals: kpi(from, to),
    previousTotals: kpi(prevFrom, prevTo),
    series: cur.points,
    previousSeries: prev.points,
    peakHours: [...peak.values()].sort((a, b) => a.weekday - b.weekday || a.hour - b.hour),
    topProducts: {
      byQuantity: top((a, b) => b.quantity - a.quantity || b.revenueCentavos - a.revenueCentavos),
      byRevenue: top((a, b) => b.revenueCentavos - a.revenueCentavos || b.quantity - a.quantity),
    },
    customers: customers(from, to),
    previousCustomers: customers(prevFrom, prevTo),
    prepTime: { averageMinutes: cur.prep, previousAverageMinutes: prev.prep },
    promos,
    wholesale: {
      revenueCentavos: wholesaleRevenue(from, to).reduce((t, o) => t + o.subtotal, 0),
      deliveredOrders: wholesaleRevenue(from, to).length,
      previousRevenueCentavos: wholesaleRevenue(prevFrom, prevTo).reduce(
        (t, o) => t + o.subtotal,
        0,
      ),
    },
  };
}

describe('analytics dashboard on seed-like history', () => {
  let s: Store;
  let h: History;
  const today = manilaDateKey(new Date());

  beforeAll(async () => {
    s = await fx.store();
    h = await seedHistory(s);
  });

  it('has enough history to mean something', () => {
    expect(h.orders.length).toBeGreaterThan(120);
    const statuses = new Set(h.orders.map((o) => o.status));
    for (const st of ['delivered', 'cancelled', 'failed']) expect(statuses).toContain(st);
    expect(h.orders.some((o) => o.type === 'wholesale' && o.status === 'delivered')).toBe(true);
  });

  it('matches a recount of every section: default 30 days by day', async () => {
    const r = (await api().get(`${s.base}/analytics`).set(bearer(s.owner)).expect(200))
      .body as MerchantAnalytics;
    expect(r).toEqual(recount(h, shiftDay(today, -29), today, 'day', today));
  });

  it('matches a recount by week and by month over other ranges', async () => {
    for (const [from, to, granularity] of [
      [shiftDay(today, -59), shiftDay(today, -4), 'week'],
      [shiftDay(today, -36), today, 'month'],
      [shiftDay(today, -10), shiftDay(today, -10), 'day'],
    ] as const) {
      const r = (
        await api()
          .get(`${s.base}/analytics?from=${from}&to=${to}&granularity=${granularity}`)
          .set(bearer(s.owner))
          .expect(200)
      ).body as MerchantAnalytics;
      expect(r).toEqual(recount(h, from, to, granularity, today));
    }
  });

  it('matches a manual SQL check straight from the tables', async () => {
    const from = shiftDay(today, -29);
    const r = (await api().get(`${s.base}/analytics`).set(bearer(s.owner)).expect(200))
      .body as MerchantAnalytics;

    const days = await db().$queryRaw<
      { day: string; orders: number; delivered: number; cancelled: number; revenue: bigint }[]
    >`
      SELECT to_char((placed_at AT TIME ZONE 'Asia/Manila')::date, 'YYYY-MM-DD') AS day,
        count(*)::int AS orders,
        count(*) FILTER (WHERE status = 'delivered')::int AS delivered,
        count(*) FILTER (WHERE status IN ('cancelled', 'failed'))::int AS cancelled,
        coalesce(sum(subtotal_centavos) FILTER (WHERE status = 'delivered'), 0)::bigint AS revenue
      FROM orders
      WHERE merchant_id = ${s.merchantId}::uuid
        AND (placed_at AT TIME ZONE 'Asia/Manila')::date BETWEEN ${from}::date AND ${today}::date
      GROUP BY 1 ORDER BY 1`;
    const nonEmpty = r.series.filter((p) => p.orders > 0);
    expect(days.map((d) => [d.day, d.orders, d.delivered, Number(d.revenue)])).toEqual(
      nonEmpty.map((p) => [p.bucket, p.orders, p.deliveredOrders, p.revenueCentavos]),
    );
    const sum = (k: 'orders' | 'delivered' | 'cancelled') => days.reduce((t, d) => t + d[k], 0);
    expect({
      orders: sum('orders'),
      delivered: sum('delivered'),
      cancelled: sum('cancelled'),
      revenue: days.reduce((t, d) => t + Number(d.revenue), 0),
    }).toEqual({
      orders: r.totals.orders,
      delivered: r.totals.deliveredOrders,
      cancelled: r.totals.cancelledOrders,
      revenue: r.totals.revenueCentavos,
    });

    const top = await db().$queryRaw<{ name: string; quantity: number; revenue: bigint }[]>`
      SELECT coalesce(p.name, oi.name) AS name, sum(oi.quantity)::int AS quantity,
        sum(oi.line_total_centavos)::bigint AS revenue
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      LEFT JOIN products p ON p.id = oi.product_id
      WHERE o.merchant_id = ${s.merchantId}::uuid AND o.status = 'delivered' AND oi.removed_at IS NULL
        AND (o.placed_at AT TIME ZONE 'Asia/Manila')::date BETWEEN ${from}::date AND ${today}::date
      GROUP BY 1 ORDER BY 3 DESC, 2 DESC, 1 LIMIT 10`;
    expect(top.map((t) => [t.name, t.quantity, Number(t.revenue)])).toEqual(
      r.topProducts.byRevenue.map((p) => [p.name, p.quantity, p.revenueCentavos]),
    );

    const [prep] = await db().$queryRaw<{ minutes: number | null }[]>`
      SELECT round(avg(extract(epoch FROM ready_at - confirmed_at) / 60), 1)::float8 AS minutes
      FROM orders
      WHERE merchant_id = ${s.merchantId}::uuid AND ready_at >= confirmed_at
        AND (placed_at AT TIME ZONE 'Asia/Manila')::date BETWEEN ${from}::date AND ${today}::date`;
    expect(prep?.minutes).toBe(r.prepTime.averageMinutes);
  });

  it('exports the same numbers to CSV', async () => {
    const r = (await api().get(`${s.base}/analytics`).set(bearer(s.owner)).expect(200))
      .body as MerchantAnalytics;
    const csv = (
      await api()
        .get(`${s.base}/analytics/export?format=csv`)
        .set(bearer(s.owner))
        .buffer(true)
        .parse((res, done) => {
          let text = '';
          res.on('data', (c: Buffer) => (text += c.toString('utf8')));
          res.on('end', () => done(null, text));
        })
        .expect(200)
    ).body as string;
    const rows = csv.split(/\r?\n/);
    expect(rows).toContain(
      `${getServerT('en')('common:analyticsReport.revenue')},${pesos(BigInt(r.totals.revenueCentavos))},${pesos(BigInt(r.previousTotals.revenueCentavos))}`,
    );
    for (const p of r.series) {
      expect(rows).toContain(
        [
          p.bucket,
          p.orders,
          p.deliveredOrders,
          pesos(BigInt(p.revenueCentavos)),
          p.averagePrepMinutes?.toFixed(1) ?? '',
        ].join(','),
      );
    }
  });
});

// ---------------------------------------------------------------------------------------------
// 2. Settlement statement vs ledger
// ---------------------------------------------------------------------------------------------

const adminPost = (path: string, body: object) =>
  api()
    .post(`/v1/admin${path}`)
    .set('x-forwarded-for', ADMIN_IP)
    .set(bearer(admin))
    .set('Idempotency-Key', randomUUID())
    .send(body);

type Rider = Awaited<ReturnType<typeof kit.riderAt>>;
const riders = new Map<string, Rider>();

/** A COD order placed through the API, picked up by a rider and delivered with the cash. */
async function deliverOrder(s: Store, price: number, photo: Buffer) {
  const fresh = await kit.riderAt(300);
  riders.set(fresh.riderId, fresh);
  const orderId = await kit.order(s, 'ready', 1000, { price });
  await kit.tick();
  const offer = must(
    await db().deliveryOffer.findFirst({
      where: { status: 'offered', delivery: { legs: { some: { orderId } } } },
    }),
    'offer',
  );
  // A rider from an earlier order may be offered it; whoever it is takes it.
  const rider = must(riders.get(offer.riderId), 'rider');
  let job = (await kit.accept(rider, offer.id).expect(200)).body as RiderJob;
  const pickup = must(job.legs.find((l) => l.orderId === orderId && l.kind === 'pickup'));
  await kit
    .riderPost(rider, kit.legUrl(job, pickup, 'arrive'))
    .send({})
    .expect(200);
  job = (
    await kit
      .riderPost(rider, kit.legUrl(job, pickup, 'pickup'))
      .send({})
      .expect(200)
  ).body as RiderJob;
  const o = must(await db().order.findUnique({ where: { id: orderId } }));
  await kit
    .riderPost(rider, kit.legUrl(job, kit.dropoffOf(job, orderId), 'deliver'))
    .field('collectedCentavos', String(o.totalCentavos - o.walletAppliedCentavos))
    .attach('photo', photo, 'proof.jpg')
    .expect(200);
  return must(await db().order.findUnique({ where: { id: orderId } }));
}

describe('settlement statement on real order flows', () => {
  it('reconciles with the ledger, column by column, on the API and the PDF', async () => {
    const photo = await proofPhoto();
    const s = await fx.store();
    const account = (
      await api()
        .post(`${s.base}/payout-accounts`)
        .set(bearer(s.owner))
        .send({
          method: 'gcash',
          accountName: s.merchant.name,
          accountNumber: randomPhone(),
          totpCode: await fx.totpCode(s.ownerId),
        })
        .expect(201)
    ).body as PayoutAccount;
    await db().payoutAccount.update({
      where: { id: account.id },
      data: { createdAt: new Date(Date.now() - 25 * HOUR) },
    });

    const delivered = [];
    for (const price of [25_000, 18_000, 32_000]) {
      delivered.push(await deliverOrder(s, price, photo));
    }

    // Part of the first order refunded, paid by the store.
    const first = must(delivered[0]);
    const refund = (
      await adminPost(`/orders/${first.id}/refunds`, {
        amountCentavos: 3_000,
        fundedBy: 'merchant',
        reason: 'One item was missing',
      }).expect(201)
    ).body as AdminRefund;
    await adminPost(`/refunds/${refund.id}/complete`, { reference: `GC-${randomUUID()}` }).expect(
      200,
    );

    // Cancelled by the customer while cooking: Cancellation Protection for the store.
    const cancelledId = await kit.order(s, 'preparing', 1000, { price: 20_000 });
    const pending = must(await db().order.findUnique({ where: { id: cancelledId } }));
    await db().$transaction((tx) =>
      transitionOrder(tx, {
        orderId: cancelledId,
        to: 'cancelled',
        actor: 'customer',
        actorUserId: pending.customerId,
        reason: 'Changed my mind',
      }),
    );
    const cancelled = must(await db().order.findUnique({ where: { id: cancelledId } }));
    expect(cancelled.cancellationCompensationCentavos).toBeGreaterThan(0n);

    // The ledger, by type, before settling.
    const store = ownerAccount('merchant', s.merchantId);
    const wallet = must(
      await db().wallet.findUnique({ where: { ownerType_ownerId_purpose: store } }),
    );
    const txs = await db().walletTransaction.findMany({ where: { walletId: wallet.id } });
    const sumOf = (pred: (t: (typeof txs)[number]) => boolean) =>
      Number(txs.filter(pred).reduce((t, x) => t + x.amountCentavos, 0n));
    const protectionJournal = journalIdFor(orderClosedKey(cancelledId, 'cancelled'));
    const ledger = {
      gross: sumOf((t) => t.type === 'earning'),
      commission: 0 - sumOf((t) => t.type === 'commission'),
      fees: 0 - sumOf((t) => t.type === 'fee'),
      refunds: sumOf((t) => t.type === 'refund'),
      protection: sumOf((t) => t.type === 'adjustment' && t.journalId === protectionJournal),
      adjustments: sumOf((t) => !['earning', 'commission', 'fee'].includes(t.type)),
      net: sumOf(() => true),
    };
    expect(ledger.net).toBe(Number(wallet.balanceCentavos));
    // And the ledger agrees with the orders.
    expect(ledger.gross).toBe(Number(delivered.reduce((t, o) => t + o.subtotalCentavos, 0n)));
    expect(ledger.protection).toBe(Number(cancelled.cancellationCompensationCentavos));
    expect(ledger.refunds).toBe(-3_000);

    const row = must(
      await db().$transaction((tx) =>
        settleMerchant(tx, s.merchantId, new Date(Date.now() + 25 * HOUR)),
      ),
    );
    const st = (await api().get(`${s.base}/settlements/${row.id}`).set(bearer(s.owner)).expect(200))
      .body as MerchantSettlement;
    expect(st).toMatchObject({
      orderCount: delivered.length,
      grossCentavos: ledger.gross,
      commissionCentavos: ledger.commission,
      feesCentavos: ledger.fees,
      refundsCentavos: ledger.refunds,
      cancellationProtectionCentavos: ledger.protection,
      adjustmentsCentavos: ledger.adjustments,
      netPayableCentavos: ledger.net,
      payout: { amountCentavos: ledger.net },
    });
    expect(
      st.grossCentavos - st.commissionCentavos - st.feesCentavos + st.adjustmentsCentavos,
    ).toBe(st.netPayableCentavos);

    // Every settled line, paged through the API, adds up to the same columns.
    const items: SettlementItem[] = [];
    let cursor: string | null = null;
    do {
      const page = (
        await api()
          .get(`${s.base}/settlements/${row.id}/items?limit=5${cursor ? `&cursor=${cursor}` : ''}`)
          .set(bearer(s.owner))
          .expect(200)
      ).body as { items: SettlementItem[]; nextCursor: string | null };
      items.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor);
    expect(items).toHaveLength(txs.length);
    const itemSum = (type?: SettlementItem['type']) =>
      items.filter((i) => !type || i.type === type).reduce((t, i) => t + i.amountCentavos, 0);
    expect(itemSum()).toBe(ledger.net);
    expect(itemSum('order')).toBe(ledger.gross);
    expect(-itemSum('commission')).toBe(ledger.commission);
    expect(itemSum('refund')).toBe(ledger.refunds);

    // The settlement paid the store out of its wallet.
    const after = must(await db().wallet.findUnique({ where: { id: wallet.id } }));
    expect(after.balanceCentavos).toBe(0n);

    // The statement PDF prints the same totals.
    await api().get(`${s.base}/settlements/${row.id}/statement`).set(bearer(s.owner)).expect(200);
    const key = must(
      (await db().settlement.findUnique({ where: { id: row.id } }))?.statementFileKey,
    );
    const text = pdfText(must(await ctx.storage.get('private', key)));
    for (const amount of [
      st.grossCentavos,
      -st.commissionCentavos,
      st.refundsCentavos,
      st.cancellationProtectionCentavos,
      st.netPayableCentavos,
    ]) {
      expect(text).toContain(pdfMoney(amount));
    }
    for (const o of [...delivered, cancelled]) expect(text).toContain(o.code);

    const check = await verifyLedger(db());
    expect(check.unbalancedJournals).toEqual([]);
    expect(check.driftedWallets).toEqual([]);
  });
});
