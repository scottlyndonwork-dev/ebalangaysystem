import type { CodRemittance, PointsEvent, RiderJob } from '@ebalangay/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type LedgerAccount,
  ownerAccount,
  PlatformAccount,
  platformAccount,
} from '../src/modules/ledger/accounts.js';
import { journalIdFor } from '../src/modules/ledger/journal.js';
import { verifyLedger } from '../src/modules/ledger/verify.js';
import { transitionOrder } from '../src/modules/orders/transitions.js';
import { dispatchKit, type KitRider, proofPhoto } from './dispatch-kit.js';
import { bearer, fixtures, must } from './fixtures.js';
import { buildTestApp } from './helpers.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
let ctx: Ctx;
const fx = fixtures(() => ctx);
const ADMIN_IP = '10.8.8.8';

let zoneId = '';
const { api, db, order, legUrl, riderPost, dropoffOf, pickedUp } = dispatchKit(
  () => ctx,
  fx,
  () => zoneId,
);

let admin = '';
const asAdmin = (method: 'get' | 'post', path: string) =>
  api()[method](`/v1/admin${path}`).set('x-forwarded-for', ADMIN_IP).set(bearer(admin));

const orderRow = async (id: string) => must(await db().order.findUnique({ where: { id } }));
const riderCod = async (id: string) =>
  must(await db().rider.findUnique({ where: { id } })).codBalanceCentavos;
const balance = async (a: LedgerAccount) =>
  (await db().wallet.findUnique({ where: { ownerType_ownerId_purpose: a } }))?.balanceCentavos ??
  0n;

/** Net amount per account in one journal, e.g. { merchant: 9000n, revenue: 1500n }. */
async function journal(key: string): Promise<Record<string, bigint>> {
  const rows = await db().walletTransaction.findMany({
    where: { journalId: journalIdFor(key) },
    include: { wallet: true },
  });
  const net: Record<string, bigint> = {};
  for (const t of rows) {
    const name = t.wallet.ownerType === 'platform' ? t.wallet.purpose : t.wallet.ownerType;
    net[name] = (net[name] ?? 0n) + t.amountCentavos;
  }
  expect(Object.values(net).reduce((a, b) => a + b, 0n)).toBe(0n);
  return net;
}

let photo = Buffer.alloc(0);
const deliver = async (
  j: { r: KitRider; job: RiderJob; orderId: string },
  collected?: bigint,
  note?: string,
) => {
  const cash = collected ?? (await orderRow(j.orderId)).totalCentavos;
  const req = riderPost(j.r, legUrl(j.job, dropoffOf(j.job, j.orderId), 'deliver'))
    .field('collectedCentavos', String(cash))
    .attach('photo', photo, 'proof.jpg');
  if (note) void req.field('note', note);
  await req.expect(200);
  return orderRow(j.orderId);
};

beforeAll(async () => {
  ctx = await buildTestApp();
  photo = await proofPhoto();
  admin = fx.tokenFor((await fx.user(['admin'])).id, ['admin'], 'admin-web');
});
afterAll(async () => {
  if (zoneId) await db().zone.update({ where: { id: zoneId }, data: { isActive: false } });
  await ctx.close();
});
beforeEach(async () => {
  if (zoneId) await db().zone.update({ where: { id: zoneId }, data: { isActive: false } });
  zoneId = (await fx.zone()).id;
});

describe('delivered order', () => {
  it('splits a COD order with tip, points and round-up between everyone', async () => {
    const j = await pickedUp(1000, undefined, {
      price: 50_050,
      checkout: { tipCentavos: 2_000, usePoints: 20, roundUpDonation: true },
      before: (userId) => db().pointsAccount.create({ data: { userId, balance: 100 } }),
    });
    const o = await deliver(j);
    expect(o.donationCentavos).toBeGreaterThan(0n);
    expect(o.pointsValueCentavos).toBe(2_000n);

    const net = await journal(`order:${o.id}:delivered`);
    const platformNet =
      o.totalCentavos - o.merchantNetCentavos - o.riderEarningCentavos - o.donationCentavos;
    expect(net).toEqual({
      cod_receivable: -o.totalCentavos,
      merchant: o.merchantNetCentavos,
      rider: o.riderEarningCentavos,
      donations: o.donationCentavos,
      promo_expense: -2_000n,
      revenue: platformNet + 2_000n,
    });
    expect(await balance(ownerAccount('merchant', j.s.merchantId))).toBe(o.merchantNetCentavos);
    expect(await balance(ownerAccount('rider', j.r.riderId))).toBe(o.riderEarningCentavos);

    const donation = must(await db().donation.findFirst({ where: { orderId: o.id } }));
    expect(donation).toMatchObject({ barangay: 'Test', city: 'Test City' });
    expect(donation.collectedAt).not.toBeNull();

    // ₱500.50 of items minus ₱20 of points = 4 points at ₱100 each.
    expect(o.pointsEarned).toBe(4);
    const points = must(
      await db().pointsAccount.findUnique({ where: { userId: must(o.customerId) } }),
    );
    expect(points).toMatchObject({ balance: 84, lifetimeEarned: 4 });
    expect(points.lastActivityAt).not.toBeNull();

    // A retried upload posts and earns nothing more.
    await deliver(j);
    expect(await balance(ownerAccount('rider', j.r.riderId))).toBe(o.riderEarningCentavos);
    expect(await db().pointsTransaction.count({ where: { orderId: o.id, type: 'earn' } })).toBe(1);
  });

  it('books short cash as a variance, not as the rider or store losing money', async () => {
    const j = await pickedUp();
    const due = (await orderRow(j.orderId)).totalCentavos;
    const o = await deliver(j, due - 500n, 'Customer was short');
    const net = await journal(`order:${o.id}:delivered`);
    expect(net).toMatchObject({
      cod_receivable: -(due - 500n),
      variance: -500n,
      merchant: o.merchantNetCentavos,
      rider: o.riderEarningCentavos,
    });
    expect(await riderCod(j.r.riderId)).toBe(due - 500n);
  });

  it('lets a store go negative when its free delivery costs more than the sale', async () => {
    const j = await pickedUp(1000, undefined, { price: 1_000, store: { freeDelivery: true } });
    const o = await deliver(j);
    expect(o.merchantNetCentavos).toBeLessThan(0n);
    expect(await balance(ownerAccount('merchant', j.s.merchantId))).toBe(o.merchantNetCentavos);
    expect((await journal(`order:${o.id}:delivered`)).variance ?? 0n).toBe(0n);
  });

  it('treats discount left unused by a replacement as no cost', async () => {
    const j = await pickedUp();
    const before = await orderRow(j.orderId);
    // What a replacement leaves behind when the discount exceeds the new total.
    await db().order.update({
      where: { id: j.orderId },
      data: { discountCentavos: before.totalCentavos + 700n, totalCentavos: 0n },
    });
    const o = await deliver(j);
    const net = await journal(`order:${o.id}:delivered`);
    expect(net.promo_expense).toBe(-before.totalCentavos);
    expect(net.variance ?? 0n).toBe(0n);
  });
});

describe('failed delivery', () => {
  type Job = Awaited<ReturnType<typeof pickedUp>>;
  const fail = async (j: Job, reason: string, withPhoto = true) => {
    const req = riderPost(j.r, legUrl(j.job, dropoffOf(j.job, j.orderId), 'fail')).field(
      'reason',
      reason,
    );
    if (withPhoto) void req.attach('photo', photo, 'door.jpg');
    await req.expect(200);
    return orderRow(j.orderId);
  };
  const pushKeys = async (orderId: string) =>
    (await db().outboxEvent.findMany({ where: { aggregateId: orderId } })).flatMap((e) => {
      const key = (e.push as { titleKey?: string } | null)?.titleKey;
      return key ? [key.replace(/^notifications:|\.title$/g, '')] : [];
    });
  const decide = (orderId: string, body: object) =>
    asAdmin('post', `/failed-deliveries/${orderId}/decide`).send(body);

  it('pays the rider (no tip) and the store at once when the customer is at fault', async () => {
    const j = await pickedUp(1000, undefined, { checkout: { tipCentavos: 2_000 } });
    const o = await fail(j, 'customer_unreachable');
    expect(o).toMatchObject({ status: 'failed', failurePay: 'paid' });
    expect(o.failedAt).not.toBeNull();
    const share = o.riderEarningCentavos - 2_000n;
    expect(share).toBeGreaterThan(0n);
    expect(await journal(`order:${o.id}:failed`)).toEqual({
      rider: share,
      merchant: o.merchantNetCentavos,
      promo_expense: -(share + o.merchantNetCentavos),
    });
    expect(await riderCod(j.r.riderId)).toBe(0n);
    expect(await pushKeys(o.id)).toEqual(
      expect.arrayContaining(['failedDeliveryPaid', 'storeFailedDeliveryPaid']),
    );
    // A retried upload pays nothing more, and there is nothing left to decide.
    await fail(j, 'customer_unreachable');
    expect(await balance(ownerAccount('rider', j.r.riderId))).toBe(share);
    await decide(o.id, { payRider: true, payStore: true, note: 'again' }).expect(409);
  });

  it('waits for an admin without a photo or when the rider may be at fault', async () => {
    const noPhoto = await pickedUp();
    const damaged = await pickedUp();
    for (const [j, reason, withPhoto] of [
      [noPhoto, 'customer_refused', false],
      [damaged, 'item_damaged', true],
    ] as const) {
      const o = await fail(j, reason, withPhoto);
      expect(o.failurePay).toBe('review');
      expect(await journal(`order:${o.id}:failed`)).toEqual({});
      const alert = await db().outboxEvent.findFirst({
        where: { aggregateId: o.id, event: 'admin.order_alert' },
      });
      expect(alert?.payload).toMatchObject({ data: { kind: 'failed_delivery' } });
    }

    const list = async (status: string) =>
      (
        await asAdmin(
          'get',
          `/failed-deliveries?status=${status}&riderId=${damaged.r.riderId}`,
        ).expect(200)
      ).body.items as { orderId: string; reason: string }[];
    expect(await list('review')).toMatchObject([
      { orderId: damaged.orderId, reason: 'item_damaged' },
    ]);
    const shot = await asAdmin('get', `/failed-deliveries/${damaged.orderId}/photo`).expect(200);
    expect(shot.body.url).toContain('/proofs/');
    await asAdmin('get', `/failed-deliveries/${noPhoto.orderId}/photo`).expect(404);

    // The store did nothing wrong; the rider dropped it.
    const both = await Promise.all(
      [1, 2].map(() =>
        decide(damaged.orderId, { payRider: false, payStore: true, note: 'Dropped the bag' }),
      ),
    );
    expect(both.map((x) => x.status).sort()).toEqual([200, 409]);
    const o = await orderRow(damaged.orderId);
    expect(o.failurePay).toBe('paid');
    expect(await journal(`order:${o.id}:failure-pay`)).toEqual({
      merchant: o.merchantNetCentavos,
      promo_expense: -o.merchantNetCentavos,
    });
    expect(await pushKeys(o.id)).toEqual(
      expect.arrayContaining(['failedDeliveryDeclined', 'storeFailedDeliveryPaid']),
    );
    expect(await list('review')).toEqual([]);

    await decide(noPhoto.orderId, {
      payRider: false,
      payStore: false,
      note: 'Never went there',
    }).expect(200);
    expect((await orderRow(noPhoto.orderId)).failurePay).toBe('declined');
    expect(await journal(`order:${noPhoto.orderId}:failure-pay`)).toEqual({});
    expect(
      await db().auditLog.count({ where: { targetId: o.id, action: 'order.failure_pay.decide' } }),
    ).toBe(1);
  });

  it('stops paying on its own when a rider has many failures in a week', async () => {
    const j = await pickedUp();
    const s = await fx.store();
    const earlier = async (daysAgo: number) =>
      db().order.update({
        where: { id: await order(s, 'confirmed') },
        data: {
          riderId: j.r.riderId,
          status: 'failed',
          failurePay: 'paid',
          failedAt: new Date(Date.now() - daysAgo * 86_400_000),
        },
      });
    for (const days of [1, 2, 8]) await earlier(days);
    const last = await earlier(3);
    expect((await fail(j, 'wrong_address')).failurePay).toBe('review');
    await decide(last.id, { payRider: true, payStore: true, note: 'Checked' }).expect(409);
  });

  it('pays nothing when an order fails before pickup', async () => {
    const id = await order(await fx.store(), 'ready');
    const o = await db().$transaction((tx) =>
      transitionOrder(tx, { orderId: id, to: 'failed', actor: 'admin', actorUserId: null }),
    );
    expect(o.failurePay).toBeNull();
    expect(await journal(`order:${id}:failed`)).toEqual({});
    await decide(id, { payRider: true, payStore: true, note: 'Nothing' }).expect(404);
  });
});

describe('cancellation protection', () => {
  it('credits the store when a customer cancels during preparation, nothing otherwise', async () => {
    const s = await fx.store();
    const cancel = (orderId: string) =>
      db().$transaction((tx) =>
        transitionOrder(tx, { orderId, to: 'cancelled', actor: 'customer', actorUserId: null }),
      );
    const early = await cancel(await order(s, 'confirmed'));
    expect(await journal(`order:${early.id}:cancelled`)).toEqual({});

    const late = await cancel(await order(s, 'preparing'));
    const comp = late.cancellationCompensationCentavos;
    expect(comp).toBeGreaterThan(0n);
    expect(await journal(`order:${late.id}:cancelled`)).toEqual({
      merchant: comp,
      promo_expense: -comp,
    });
  });
});

describe('COD remittance', () => {
  const remit = (r: KitRider, body: object) =>
    api().post('/v1/rider/cod/remittances').set(bearer(r.token)).send(body);

  it('moves confirmed cash from the rider to the platform', async () => {
    const j = await pickedUp();
    const o = await deliver(j);
    const amount = Number(o.totalCentavos);
    const rem = (await remit(j.r, { amountCentavos: amount, method: 'cash_hub' }).expect(201))
      .body as CodRemittance;
    expect(await journal(`cod-remittance:${rem.id}`)).toEqual({});
    await asAdmin('post', `/cod/remittances/${rem.id}/confirm`).send({}).expect(200);
    expect(await journal(`cod-remittance:${rem.id}`)).toEqual({
      cod_receivable: o.totalCentavos,
      cash_clearing: -o.totalCentavos,
    });
    // Earnings are untouched.
    expect(await balance(ownerAccount('rider', j.r.riderId))).toBe(o.riderEarningCentavos);
  });

  it('pays COD from earnings at once, up to what the rider has earned', async () => {
    const j = await pickedUp();
    const o = await deliver(j);
    const earned = Number(o.riderEarningCentavos);
    expect(o.totalCentavos).toBeGreaterThan(o.riderEarningCentavos);

    const over = await remit(j.r, {
      amountCentavos: earned + 1,
      method: 'wallet_offset',
    });
    expect(over.body.error.code).toBe('INSUFFICIENT_BALANCE');
    expect(await riderCod(j.r.riderId)).toBe(o.totalCentavos);
    expect(await db().codRemittance.count({ where: { riderId: j.r.riderId } })).toBe(0);

    const ok = (await remit(j.r, { amountCentavos: earned, method: 'wallet_offset' }).expect(201))
      .body as CodRemittance;
    expect(ok).toMatchObject({ status: 'confirmed', method: 'wallet_offset' });
    expect(await riderCod(j.r.riderId)).toBe(o.totalCentavos - o.riderEarningCentavos);
    expect(await balance(ownerAccount('rider', j.r.riderId))).toBe(0n);
  });
});

describe('points events', () => {
  it('multiplies points for orders placed while one runs, and admins can end it', async () => {
    const s = await fx.store();
    const other = await fx.store();
    const now = Date.now();
    const body = {
      title: 'Double points',
      multiplierBps: 20_000,
      merchantId: s.merchantId,
      startsAt: new Date(now - 60_000).toISOString(),
      endsAt: new Date(now + 3_600_000).toISOString(),
    };
    await asAdmin('post', '/points/events')
      .send({ ...body, endsAt: body.startsAt })
      .expect(400);
    await api().post('/v1/admin/points/events').set(bearer(s.owner)).send(body).expect(403);
    const event = (await asAdmin('post', '/points/events').send(body).expect(201))
      .body as PointsEvent;

    const during = await order(s, 'ready', 1000, { price: 30_000 });
    const elsewhere = await order(other, 'ready', 1000, { price: 30_000 });
    const ended = (await asAdmin('post', `/points/events/${event.id}/end`).send().expect(200))
      .body as PointsEvent;
    expect(Date.parse(ended.endsAt)).toBeLessThan(Date.parse(body.endsAt));
    await asAdmin('post', `/points/events/${event.id}/end`).send().expect(409);
    const after = await order(s, 'ready', 1000, { price: 30_000 });

    const finish = async (orderId: string) => {
      await db().order.update({ where: { id: orderId }, data: { status: 'rider_nearby' } });
      const o = await db().$transaction((tx) =>
        transitionOrder(tx, { orderId, to: 'delivered', actor: 'admin', actorUserId: null }),
      );
      return o.pointsEarned;
    };
    expect(await finish(during)).toBe(6);
    expect(await finish(elsewhere)).toBe(3);
    expect(await finish(after)).toBe(3);

    const list = await asAdmin('get', `/points/events?merchantId=${s.merchantId}`).expect(200);
    expect(list.body.items.map((e: PointsEvent) => e.id)).toEqual([event.id]);
    expect(
      await db().auditLog.count({
        where: { targetId: event.id, action: { startsWith: 'points.' } },
      }),
    ).toBe(2);
  });
});

it('keeps the whole ledger balanced', async () => {
  expect(await verifyLedger(db())).toMatchObject({ ok: true });
  expect(await balance(platformAccount(PlatformAccount.COD_RECEIVABLE))).toBeLessThanOrEqual(0n);
});
