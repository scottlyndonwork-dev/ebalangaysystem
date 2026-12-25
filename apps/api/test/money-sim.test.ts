/**
 * Money simulation (the 2E acceptance run). Random orders go through the real API: vouchers,
 * points, tips, round-ups, wallet + COD, dropped items, cancellations, failed deliveries, wrong
 * cash, refunds, remittances, cashouts and settlements. Every money request is sent twice at once.
 *
 * The test keeps its own books from what happened outside the ledger (cash that changed hands, the
 * order's priced amounts) and compares every account with them after each round.
 * MONEY_SIM_SEED=<seed> repeats a run's choices (dispatch may still pick other riders).
 */
import { randomUUID } from 'node:crypto';
import type {
  AdminRefund,
  CodRemittance,
  MerchantOrder,
  Payout,
  RiderJob,
} from '@ebalangay/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OrderStatus } from '../src/generated/prisma/client.js';
import { deliveryCodeFor } from '../src/modules/dispatch/job-actions.js';
import { ownerAccount, PlatformAccount } from '../src/modules/ledger/accounts.js';
import { verifyLedger } from '../src/modules/ledger/verify.js';
import { transitionOrder } from '../src/modules/orders/transitions.js';
import { settleMerchant } from '../src/modules/settlements/service.js';
import { dispatchKit, type KitRider, type KitStore, proofPhoto } from './dispatch-kit.js';
import { bearer, fixtures, must } from './fixtures.js';
import { buildTestApp, randomIp, randomPhone } from './helpers.js';

const SEED = Number(process.env.MONEY_SIM_SEED ?? 2026);
const ROUNDS = 8;
const ORDERS_PER_ROUND = 6;
const RIDERS = 4;
const HOUR = 3_600_000;
const WALLET_SWITCH = 'customer_wallet_enabled';

let ctx: Awaited<ReturnType<typeof buildTestApp>>;
let zoneId = '';
let admin = '';
let photo = Buffer.alloc(0);
const fx = fixtures(() => ctx);
const { tick, north, move, legUrl } = dispatchKit(
  () => ctx,
  fx,
  () => zoneId,
);
const db = () => ctx.app.db;

type Customer = Awaited<ReturnType<typeof fx.customer>>;
interface SimStore extends KitStore {
  mainId: string;
  extraId: string;
  voucher: string;
}
interface SimRider extends KitRider {
  accountId: string;
}

// ---------- seeded choices ----------

let state = SEED >>> 0;
/** mulberry32. Only called between parallel steps, so a seed always makes the same choices. */
function rand(): number {
  state = (state + 0x6d2b79f5) >>> 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
}
const chance = (p: number) => rand() < p;
const between = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
const pick = <T>(from: readonly T[]): T => must(from[Math.floor(rand() * from.length)]);

// ---------- the test's own books ----------

/** What each account should hold, in the owner's favour. `bank` and `cash` are real money. */
const books = {
  owed: new Map<string, bigint>(),
  cash: new Map<string, bigint>(),
  points: new Map<string, number>(),
  bank: 0n,
  /** Revenue less promo cost. */
  profit: 0n,
  escrow: 0n,
  payouts: 0n,
  donations: 0n,
  variance: 0n,
};
const add = (m: Map<string, bigint>, key: string, amount: bigint) =>
  m.set(key, (m.get(key) ?? 0n) + amount);
const owe = (type: 'customer' | 'rider' | 'merchant', id: string, amount: bigint) =>
  add(books.owed, `${type}:${id}`, amount);
const owed = (type: string, id: string) => books.owed.get(`${type}:${id}`) ?? 0n;

const seen: Record<string, number> = {};
const count = (what: string) => {
  seen[what] = (seen[what] ?? 0) + 1;
};

let platformStart: Record<string, bigint> = {};
async function platformBalances(): Promise<Record<string, bigint>> {
  const rows = await db().wallet.findMany({ where: { ownerType: 'platform' } });
  return Object.fromEntries(rows.map((w) => [w.purpose, w.balanceCentavos]));
}

async function expectBooksToMatch(when: string): Promise<void> {
  const now = await platformBalances();
  const moved = (p: string) => (now[p] ?? 0n) - (platformStart[p] ?? 0n);
  const riderCash = [...books.cash.values()].reduce((a, b) => a + b, 0n);
  expect(
    {
      bank: -moved(PlatformAccount.CASH_CLEARING),
      riderCash: -moved(PlatformAccount.COD_RECEIVABLE),
      profit: moved(PlatformAccount.REVENUE) + moved(PlatformAccount.PROMO_EXPENSE),
      escrow: moved(PlatformAccount.ORDER_ESCROW),
      payouts: moved(PlatformAccount.PAYOUTS_CLEARING),
      donations: moved(PlatformAccount.DONATIONS),
      variance: moved(PlatformAccount.VARIANCE),
    },
    when,
  ).toEqual({
    bank: books.bank,
    riderCash,
    profit: books.profit,
    escrow: books.escrow,
    payouts: books.payouts,
    donations: books.donations,
    variance: books.variance,
  });

  const ids = [...books.owed.keys()].map((k) => must(k.split(':')[1]));
  const wallets = await db().wallet.findMany({ where: { ownerId: { in: ids } } });
  const actual = new Map(wallets.map((w) => [`${w.ownerType}:${w.ownerId}`, w.balanceCentavos]));
  for (const [key, amount] of books.owed)
    expect(actual.get(key) ?? 0n, `${when}: ${key}`).toBe(amount);

  for (const [riderId, cash] of books.cash) {
    const r = await db().rider.findUniqueOrThrow({ where: { id: riderId } });
    expect(r.codBalanceCentavos, `${when}: cash of ${riderId}`).toBe(cash);
  }
  for (const [userId, points] of books.points) {
    const a = await db().pointsAccount.findUnique({ where: { userId } });
    expect(a?.balance ?? 0, `${when}: points of ${userId}`).toBe(points);
  }

  const check = await verifyLedger(db());
  expect(check, when).toEqual({ ok: true, unbalancedJournals: [], driftedWallets: [] });
}

// ---------- requests ----------

/** Own IP per request: the per-IP limit isn't what is being tested. */
const send = (method: 'post' | 'put', url: string, token: string) =>
  request(ctx.app.server)[method](url).set('x-forwarded-for', randomIp()).set(bearer(token));
const asAdmin = (path: string, body: object = {}, key: string = randomUUID()) =>
  send('post', `/v1/admin${path}`, admin).set('Idempotency-Key', key).send(body);

/**
 * Sends the same request twice at once. Exactly one may take effect: the other is answered with
 * the same result (`replay`) or told it is too late.
 */
async function twice(make: () => request.Test, ok: number, replay: number): Promise<unknown> {
  const res = await Promise.all([make(), make()]);
  const statuses = res.map((r) => r.status).sort();
  expect(statuses, JSON.stringify(res.map((r) => r.body))).toEqual([ok, replay].sort());
  return must(res.find((r) => r.status === ok)).body;
}

const orderRow = (id: string) => db().order.findUniqueOrThrow({ where: { id } });

// ---------- orders ----------

interface Plan {
  customer: Customer;
  store: SimStore;
  quantity: number;
  withExtra: boolean;
  voucher: string | null;
  tipCentavos: number;
  usePoints: number;
  roundUpDonation: boolean;
  useWallet: boolean;
  fate: 'deliver' | 'fail' | 'cancel' | 'cancel-early';
  /** Cash handed over, less what was due. */
  cashDiff: number;
  /** For a failed delivery: does the rider take a photo, and what does ops decide if asked. */
  failPhoto: boolean;
  payRider: boolean;
  payStore: boolean;
}

async function place(p: Plan): Promise<string> {
  const { customer: c, store: s } = p;
  const addItem = async (productId: string, quantity: number) =>
    (
      await send('post', '/v1/carts/items', c.token)
        .send({ merchantId: s.merchantId, productId, quantity })
        .expect(200)
    ).body as { id: string };
  const cart = await addItem(s.mainId, p.quantity);
  if (p.withExtra) await addItem(s.extraId, 1);
  if (p.voucher) {
    await send('put', `/v1/carts/${cart.id}/voucher`, c.token)
      .send({ code: p.voucher })
      .expect(200);
  }
  const key = randomUUID();
  const placed = (await twice(
    () =>
      send('post', '/v1/orders', c.token).set('Idempotency-Key', key).send({
        cartId: cart.id,
        addressId: c.addressId,
        paymentMethod: 'cod',
        tipCentavos: p.tipCentavos,
        usePoints: p.usePoints,
        roundUpDonation: p.roundUpDonation,
        useWallet: p.useWallet,
      }),
    201,
    200,
  )) as MerchantOrder;

  const o = await orderRow(placed.id);
  owe('customer', c.userId, -o.walletAppliedCentavos);
  books.escrow += o.walletAppliedCentavos;
  books.points.set(c.userId, (books.points.get(c.userId) ?? 0) - o.pointsRedeemed);
  if (o.walletAppliedCentavos) count('wallet + COD');
  if (o.discountCentavos) count('voucher');
  if (o.pointsRedeemed) count('points');
  if (o.donationCentavos) count('round-up');
  return o.id;
}

/** The store is out of the extra item and the customer takes it off instead of a replacement. */
async function dropExtra(p: Plan, orderId: string): Promise<void> {
  const before = await orderRow(orderId);
  const item = await db().orderItem.findFirstOrThrow({
    where: { orderId, productId: p.store.extraId },
  });
  const res = await send('post', `${p.store.base}/orders/${orderId}/replacements`, p.store.owner)
    .send({ orderItemId: item.id, productId: p.store.mainId })
    .expect((r) => expect(r.status).toBeLessThan(300));
  const id = must((res.body as MerchantOrder).replacements[0]).id;
  await send('post', `/v1/orders/${orderId}/replacements/${id}/respond`, p.customer.token)
    .send({ accept: false })
    .expect(200);
  const after = await orderRow(orderId);
  expect(after.subtotalCentavos).toBeLessThan(before.subtotalCentavos);
  const back = before.walletAppliedCentavos - after.walletAppliedCentavos;
  owe('customer', p.customer.userId, back);
  books.escrow -= back;
  count('dropped item');
  if (back) count('wallet excess');
}

/** Cancelled or failed: whatever the customer put in comes back. */
async function bookClosed(p: Plan, orderId: string): Promise<void> {
  const o = await orderRow(orderId);
  owe('customer', p.customer.userId, o.walletAppliedCentavos);
  books.escrow -= o.walletAppliedCentavos;
  books.points.set(p.customer.userId, must(books.points.get(p.customer.userId)) + o.pointsRedeemed);
  const protection = p.fate === 'cancel' ? o.cancellationCompensationCentavos : 0n;
  if (p.fate === 'cancel') expect(protection).toBeGreaterThan(0n);
  owe('merchant', o.merchantId, protection);
  books.profit -= protection;
  count(p.fate);
}

/** The platform pays for a failed delivery: at once with a photo, else as ops decides. */
async function payFailure(p: Plan, orderId: string, riderId: string): Promise<void> {
  const o = await orderRow(orderId);
  const atOnce = o.failurePay === 'paid';
  if (!p.failPhoto) expect(atOnce).toBe(false);
  if (!atOnce) {
    const body = { payRider: p.payRider, payStore: p.payStore, note: 'Checked' };
    await twice(() => asAdmin(`/failed-deliveries/${orderId}/decide`, body), 200, 409);
  }
  const rider = atOnce || p.payRider ? o.riderEarningCentavos - o.tipCentavos : 0n;
  const net = o.merchantNetCentavos > 0n ? o.merchantNetCentavos : 0n;
  const store = atOnce || p.payStore ? net : 0n;
  owe('rider', riderId, rider);
  owe('merchant', o.merchantId, store);
  books.profit -= rider + store;
  count(atOnce ? 'failure paid at once' : 'failure reviewed');
}

async function bookDelivered(p: Plan, orderId: string, riderId: string, collected: bigint) {
  const o = await orderRow(orderId);
  expect(o).toMatchObject({ status: 'delivered', riderId });
  const due = o.totalCentavos - o.walletAppliedCentavos;
  books.escrow -= o.walletAppliedCentavos;
  add(books.cash, riderId, collected);
  books.variance += collected - due;
  owe('merchant', o.merchantId, o.merchantNetCentavos);
  owe('rider', riderId, o.riderEarningCentavos);
  books.donations += o.donationCentavos;
  books.profit +=
    o.totalCentavos - o.merchantNetCentavos - o.riderEarningCentavos - o.donationCentavos;
  books.points.set(p.customer.userId, must(books.points.get(p.customer.userId)) + o.pointsEarned);
  count('deliver');
  if (collected !== due) count('wrong cash');
}

const cancel = (orderId: string) =>
  db().$transaction((tx) =>
    transitionOrder(tx, { orderId, to: 'cancelled', actor: 'customer', actorUserId: null }),
  );

/** A rider works one delivery (one or two orders), stop by stop. */
async function drive(r: SimRider, first: RiderJob, plans: Map<string, Plan>): Promise<void> {
  for (const leg of [...first.legs].sort((a, b) => a.sequence - b.sequence)) {
    const p = must(plans.get(leg.orderId), 'plan');
    if (leg.kind === 'pickup') {
      await send('post', legUrl(first, leg, 'arrive'), r.token)
        .send({})
        .expect(200);
      await send('post', legUrl(first, leg, 'pickup'), r.token)
        .send({})
        .expect(200);
      continue;
    }
    if (p.fate === 'fail') {
      const req = send('post', legUrl(first, leg, 'fail'), r.token).field(
        'reason',
        'customer_unreachable',
      );
      if (p.failPhoto) void req.attach('photo', photo, 'door.jpg');
      await req.expect(200);
      await bookClosed(p, leg.orderId);
      await payFailure(p, leg.orderId, r.riderId);
      continue;
    }
    const o = await orderRow(leg.orderId);
    const due = o.totalCentavos - o.walletAppliedCentavos;
    const collected = due + BigInt(p.cashDiff) > 0n ? due + BigInt(p.cashDiff) : due;
    const otp = await deliveryCodeFor(db(), ctx.app.env.DATA_ENCRYPTION_KEY, o);
    const deliver = () => {
      const req = send('post', legUrl(first, leg, 'deliver'), r.token)
        .field('collectedCentavos', String(collected))
        .attach('photo', photo, 'proof.jpg');
      if (collected !== due) void req.field('note', 'Customer paid another amount');
      if (otp) void req.field('otp', otp);
      return req;
    };
    const res = await Promise.all([deliver(), deliver()]);
    expect(res.map((x) => x.status)).toContain(200);
    for (const x of res) expect([200, 409]).toContain(x.status);
    await bookDelivered(p, leg.orderId, r.riderId, collected);
  }
}

/** Real dispatch until every order has a rider, then all riders drive at the same time. */
async function dispatchAndDrive(riders: SimRider[], plans: Map<string, Plan>): Promise<void> {
  const at = new Date().toISOString();
  for (const r of riders) {
    await send('post', '/v1/rider/location', r.token)
      .send({ pings: [{ ...north(300), heading: 0, speedMps: 0, accuracyM: 5, recordedAt: at }] })
      .expect(200);
  }
  const byId = new Map(riders.map((r) => [r.riderId, r]));
  const left = () =>
    db().order.count({ where: { id: { in: [...plans.keys()] }, status: 'ready', riderId: null } });
  for (let i = 0; i < 20 && (await left()); i++) {
    await tick();
    const offers = await db().deliveryOffer.findMany({
      where: { riderId: { in: [...byId.keys()] }, status: 'offered' },
    });
    for (const o of offers) {
      await send('post', `/v1/rider/offers/${o.id}/accept`, must(byId.get(o.riderId)).token).expect(
        200,
      );
    }
  }
  expect(await left(), 'orders without a rider').toBe(0);
  await Promise.all(
    riders.map(async (r) => {
      const res = await request(ctx.app.server)
        .get('/v1/rider/deliveries/active')
        .set('x-forwarded-for', randomIp())
        .set(bearer(r.token))
        .expect(200);
      const jobs = (res.body as { jobs: RiderJob[] }).jobs;
      for (const job of jobs) await drive(r, job, plans);
    }),
  );
}

// ---------- money after delivery ----------

async function remit(r: SimRider, amount: bigint, method: string): Promise<void> {
  if (amount <= 0n) return;
  const rem = (
    await send('post', '/v1/rider/cod/remittances', r.token)
      .send({
        amountCentavos: Number(amount),
        method,
        ...(method === 'gcash' ? { providerRef: `SIM-${randomUUID()}` } : {}),
      })
      .expect(201)
  ).body as CodRemittance;
  if (method === 'wallet_offset') {
    owe('rider', r.riderId, -amount);
  } else {
    await twice(() => asAdmin(`/cod/remittances/${rem.id}/confirm`), 200, 409);
    books.bank += amount;
  }
  add(books.cash, r.riderId, -amount);
  count(`remit ${method}`);
}

interface RefundPlan {
  orderId: string;
  share: number;
  destination: 'wallet' | 'manual';
  fundedBy: 'platform' | 'merchant' | 'rider';
  send: boolean;
}

async function refund(p: RefundPlan): Promise<void> {
  const o = await orderRow(p.orderId);
  const amount = BigInt(Math.max(1, Math.floor(Number(o.totalCentavos) * p.share)));
  const key = randomUUID();
  const body = {
    amountCentavos: Number(amount),
    destination: p.destination,
    fundedBy: p.fundedBy,
    reason: 'Item was missing',
  };
  const r = (await twice(
    () => asAdmin(`/orders/${o.id}/refunds`, body, key),
    201,
    200,
  )) as AdminRefund;
  if (p.destination === 'manual') {
    if (!p.send) {
      await twice(() => asAdmin(`/refunds/${r.id}/fail`, { note: 'Not valid' }), 200, 409);
      count('refund refused');
      return;
    }
    const reference = `SIM-${randomUUID()}`;
    await twice(() => asAdmin(`/refunds/${r.id}/complete`, { reference }), 200, 409);
    books.bank -= amount;
  } else {
    owe('customer', must(o.customerId), amount);
  }
  // Each order is refunded once at most here, so its shares are simple.
  const items =
    o.subtotalCentavos - (o.discountCentavos - o.deliveryDiscountCentavos) - o.pointsValueCentavos;
  const part = amount < items ? amount : items;
  const customerId = must(o.customerId);
  const points = must(books.points.get(customerId));
  const back = items > 0n ? Number((BigInt(o.pointsEarned) * part) / items) : 0;
  books.points.set(customerId, points - Math.min(points, back));
  if (back) count('points taken back');

  if (p.fundedBy === 'platform') books.profit -= amount;
  if (p.fundedBy === 'merchant') {
    const commission = items > 0n ? (o.commissionCentavos * part) / items : 0n;
    owe('merchant', o.merchantId, commission - amount);
    books.profit -= commission;
    if (commission) count('commission returned');
  }
  if (p.fundedBy === 'rider') owe('rider', must(o.riderId), -amount);
  count(`refund ${p.destination}`);
}

/** Ops sends a requested payout, or the transfer bounces and the money goes back. */
async function finishPayout(
  id: string,
  payee: { type: 'rider' | 'merchant'; id: string },
  amount: bigint,
  bounces: boolean,
): Promise<void> {
  await twice(() => asAdmin(`/payouts/${id}/start`), 200, 409);
  if (bounces) {
    await twice(() => asAdmin(`/payouts/${id}/fail`, { reason: 'Account limit' }), 200, 409);
    owe(payee.type, payee.id, amount);
    count('payout bounced');
  } else {
    const reference = `SIM-${randomUUID()}`;
    await twice(() => asAdmin(`/payouts/${id}/complete`, { reference }), 200, 409);
    books.bank -= amount;
    count(`payout ${payee.type}`);
  }
  books.payouts -= amount;
}

async function cashout(r: SimRider, bounces: boolean): Promise<void> {
  const amount = owed('rider', r.riderId);
  if (amount < 10_000n) return;
  const key = randomUUID();
  const p = (await twice(
    () =>
      send('post', '/v1/rider/payouts', r.token)
        .set('Idempotency-Key', key)
        .send({ amountCentavos: Number(amount), payoutAccountId: r.accountId }),
    201,
    200,
  )) as Payout;
  expect(p.underReview).toBe(false);
  owe('rider', r.riderId, -amount);
  books.payouts += amount;
  await finishPayout(p.id, { type: 'rider', id: r.riderId }, amount, bounces);
}

async function settle(s: SimStore, bounces: boolean): Promise<void> {
  const due = owed('merchant', s.merchantId);
  // As if a day had passed, in two jobs at once.
  const later = new Date(Date.now() + 25 * HOUR);
  const run = () => db().$transaction((tx) => settleMerchant(tx, s.merchantId, later));
  const done = (await Promise.all([run(), run()])).filter((x) => x !== null);
  if (due < 10_000n) {
    expect(done).toHaveLength(0);
    return;
  }
  expect(done).toHaveLength(1);
  const st = must(done[0]);
  // Nothing is left out and nothing is paid twice: a settlement always clears the balance.
  expect(st.netPayableCentavos).toBe(due);
  await db().settlement.update({
    where: { id: st.id },
    data: { cutoffAt: new Date(Date.now() - 25 * HOUR) },
  });
  const payee = { type: 'merchant', id: s.merchantId } as const;
  const payoutId = async () =>
    (
      await db().payout.findFirstOrThrow({
        where: { settlementId: st.id, status: 'pending' },
        select: { id: true },
      })
    ).id;
  owe('merchant', s.merchantId, -due);
  books.payouts += due;
  await finishPayout(await payoutId(), payee, due, bounces);
  if (!bounces) return;
  await twice(() => asAdmin(`/settlements/${st.id}/retry`), 200, 409);
  owe('merchant', s.merchantId, -due);
  books.payouts += due;
  await finishPayout(await payoutId(), payee, due, false);
}

// ---------- world ----------

async function makeVoucher(funding: 'platform' | 'merchant', merchantId: string | null) {
  const v = await db().voucher.create({
    data: {
      code: `S${randomUUID().slice(0, 8).toUpperCase()}`,
      title: 'Sim',
      discountType: 'percent',
      percentBps: 1_250,
      funding,
      merchantId,
      perUserLimit: 1_000,
      startsAt: new Date(Date.now() - HOUR),
      endsAt: new Date(Date.now() + HOUR),
    },
  });
  return v.code;
}

const aged = (id: string) =>
  db().payoutAccount.update({
    where: { id },
    data: { createdAt: new Date(Date.now() - 25 * HOUR) },
  });

async function makeStore(i: number): Promise<SimStore> {
  const s = await fx.store({ freeDelivery: i === 1 });
  // One store with its own commission, so the split isn't the same everywhere.
  if (i === 2) {
    await db().merchant.update({ where: { id: s.merchantId }, data: { commissionBps: 733 } });
  }
  const main = await fx.product(s.merchantId, { price: 4_999 + i * 3_333 });
  const extra = await fx.product(s.merchantId, { price: 7_777 });
  if (i === 0) {
    await db().flashSaleEvent.create({
      data: {
        merchantId: s.merchantId,
        name: 'Sim sale',
        startsAt: new Date(Date.now() - HOUR),
        endsAt: new Date(Date.now() + HOUR),
        merchants: {
          create: { merchantId: s.merchantId, productIds: [extra.id], discountBps: 1_533 },
        },
      },
    });
  }
  const res = await send('post', `${s.base}/payout-accounts`, s.owner)
    .send({
      method: 'gcash',
      accountName: s.merchant.name,
      accountNumber: randomPhone(),
      totpCode: await fx.totpCode(s.ownerId),
    })
    .expect(201);
  await aged((res.body as { id: string }).id);
  return {
    ...s,
    mainId: main.id,
    extraId: extra.id,
    voucher: await makeVoucher('merchant', s.merchantId),
  };
}

async function makeRider(): Promise<SimRider> {
  const r = await fx.rider();
  await db().user.update({ where: { id: r.userId }, data: { lastName: 'Santos' } });
  const res = await send('post', '/v1/rider/payout-accounts', r.token)
    .send({ method: 'gcash', accountName: 'Pedro Santos', accountNumber: randomPhone() })
    .expect(201);
  const accountId = (res.body as { id: string }).id;
  await aged(accountId);
  books.cash.set(r.riderId, 0n);
  owe('rider', r.riderId, 0n);
  return { ...r, accountId };
}

async function makeCustomer(distance: number): Promise<Customer> {
  const c = await fx.customer(distance);
  await db().pointsAccount.create({ data: { userId: c.userId, balance: 500 } });
  books.points.set(c.userId, 500);
  return c;
}

beforeAll(async () => {
  ctx = await buildTestApp();
  photo = await proofPhoto();
  admin = fx.tokenFor((await fx.user(['admin'])).id, ['admin'], 'admin-web');
  zoneId = (await fx.zone()).id;
  await db().platformSetting.upsert({
    where: { key: WALLET_SWITCH },
    update: { value: true },
    create: { key: WALLET_SWITCH, value: true },
  });
});
afterAll(async () => {
  await db().platformSetting.deleteMany({ where: { key: WALLET_SWITCH } });
  if (zoneId) await db().zone.update({ where: { id: zoneId }, data: { isActive: false } });
  await ctx.close();
});

describe(`money simulation, seed ${SEED}`, () => {
  let stores: SimStore[];
  let riders: SimRider[];
  let customers: Customer[];
  let platformVoucher = '';

  beforeAll(async () => {
    platformStart = await platformBalances();
    stores = [await makeStore(0), await makeStore(1), await makeStore(2)];
    riders = [];
    for (let i = 0; i < RIDERS; i++) riders.push(await makeRider());
    customers = [];
    for (let i = 0; i < ORDERS_PER_ROUND * 2; i++) {
      customers.push(await makeCustomer(between(500, 2_500)));
    }
    platformVoucher = await makeVoucher('platform', null);
  });

  const makePlan = (customer: Customer, i: number, round: number): Plan => {
    const credit = owed('customer', customer.userId);
    const anyStore = pick(stores);
    // Enough credit to cover a small order: taking an item off then leaves wallet money over.
    const rich = credit >= 15_000n;
    const store = rich ? must(stores[0]) : anyStore;
    return {
      customer,
      store,
      quantity: rich ? 1 : between(1, 5),
      withExtra: chance(0.35) || rich,
      voucher: chance(0.4) ? pick([store.voucher, platformVoucher]) : null,
      tipCentavos: chance(0.4) ? between(1, 5_000) : 0,
      usePoints: chance(0.3) ? between(1, 30) : 0,
      roundUpDonation: chance(0.4),
      useWallet: credit > 0n,
      // The first round has one of each, so every seed covers them.
      fate:
        (round === 0 ? (['fail', 'cancel', 'cancel-early'] as const)[i] : undefined) ??
        pick([
          ...Array<'deliver'>(9).fill('deliver'),
          'fail' as const,
          'cancel' as const,
          'cancel-early' as const,
        ]),
      cashDiff: chance(0.2) ? between(-1_500, 1_500) : 0,
      // The first failure of a run is paid at once; a later one goes to ops.
      failPhoto: chance(0.5) || round === 0,
      payRider: chance(0.5),
      payStore: chance(0.7),
    };
  };

  async function runRound(round: number): Promise<void> {
    // Different customers each time within a round; they come back in later rounds.
    const start = (round % 2) * ORDERS_PER_ROUND;
    const planned = customers
      .slice(start, start + ORDERS_PER_ROUND)
      .map((c, i) => makePlan(c, i, round));
    const placed: [string, Plan][] = [];
    await Promise.all(
      planned.map(async (p) => {
        const id = await place(p);
        const to = (s: OrderStatus) => move(id, s, 'merchant');
        await to('confirmed');
        if (p.fate === 'cancel-early') {
          await cancel(id);
          return bookClosed(p, id);
        }
        if (p.withExtra) await dropExtra(p, id);
        await to('preparing');
        if (p.fate === 'cancel') {
          await cancel(id);
          return bookClosed(p, id);
        }
        await to('ready');
        placed.push([id, p]);
      }),
    );
    // Back in plan order, so the choices below don't depend on which request finished first.
    const active = new Map(placed.sort(([, a], [, b]) => planned.indexOf(a) - planned.indexOf(b)));
    await dispatchAndDrive(riders, active);
    await expectBooksToMatch(`round ${round}, after deliveries`);

    const delivered = [...active].filter(([, p]) => p.fate === 'deliver').map(([id]) => id);
    // The largest order always gets most of it back as wallet credit, to spend in a later round.
    const totals = await Promise.all(
      delivered.map(async (id) => (await orderRow(id)).totalCentavos),
    );
    const largest = delivered[totals.indexOf(totals.reduce((a, b) => (b > a ? b : a), 0n))];
    const refunds = delivered.flatMap((orderId): RefundPlan[] =>
      chance(0.4) || orderId === largest
        ? [
            {
              orderId,
              share: orderId === largest ? 0.8 : 0.05 + rand() * 0.45,
              destination: orderId === largest ? 'wallet' : pick(['wallet', 'manual']),
              // Riders pay for small ones only, or they would have no earnings left to cash out.
              fundedBy: pick(['platform', 'merchant']),
              send: chance(0.8),
            },
          ]
        : [],
    );
    for (const x of refunds) {
      if (x.orderId !== largest && chance(0.3))
        Object.assign(x, { fundedBy: 'rider', share: 0.03 });
    }
    const remits = riders.map((r) => ({ r, go: chance(0.5), offset: chance(0.3) }));
    const paying = stores.map((s) => ({ s, go: chance(0.3), bounces: chance(0.3) }));
    // Refunds, remittances and customers' money all move at once.
    await Promise.all([
      ...refunds.map(refund),
      ...remits.map(async ({ r, go, offset }) => {
        const cash = books.cash.get(r.riderId) ?? 0n;
        if (go) await remit(r, offset ? cash / 10n : cash, offset ? 'cash_hub' : 'gcash');
      }),
    ]);
    // Balances are known again: pay riders and stores, and let riders use earnings for COD.
    await Promise.all([
      ...paying.map(async ({ s, go, bounces }) => (go ? settle(s, bounces) : undefined)),
      ...remits.map(async ({ r, offset }) => {
        const cash = books.cash.get(r.riderId) ?? 0n;
        const earned = owed('rider', r.riderId);
        if (offset && earned > 0n)
          await remit(r, (cash < earned ? cash : earned) / 2n, 'wallet_offset');
      }),
    ]);
    await expectBooksToMatch(`round ${round}, after payouts`);
  }

  it('matches independent books after every round', async () => {
    for (let round = 0; round < ROUNDS; round++) await runRound(round);
    // The run is only worth something if it really did all of this.
    for (const what of [
      'deliver',
      'fail',
      'failure paid at once',
      'cancel',
      'cancel-early',
      'voucher',
      'points',
      'round-up',
      'wallet + COD',
      'dropped item',
      'wallet excess',
      'wrong cash',
      'refund wallet',
      'refund manual',
      'points taken back',
      'commission returned',
      'remit gcash',
      'remit wallet_offset',
      'payout merchant',
    ]) {
      expect(seen[what] ?? 0, `${what} in ${JSON.stringify(seen)}`).toBeGreaterThan(0);
    }
  }, 300_000);

  it('leaves the bank with exactly what the platform owns or still owes', async () => {
    await Promise.all(riders.map((r) => remit(r, books.cash.get(r.riderId) ?? 0n, 'cash_hub')));
    // One bounced cashout (the rider with most to cash out), then everybody is paid.
    const top = riders.reduce((a, b) =>
      owed('rider', b.riderId) > owed('rider', a.riderId) ? b : a,
    );
    await Promise.all([
      ...riders.map(async (r) => {
        if (r === top) await cashout(r, true);
        await cashout(r, false);
      }),
      ...stores.map((s, i) => settle(s, i === 0)),
    ]);
    await expectBooksToMatch('after the wind-up');

    expect(books.payouts).toBe(0n);
    expect(books.escrow).toBe(0n);
    for (const cash of books.cash.values()) expect(cash).toBe(0n);
    const stillOwed = [...books.owed.values()].reduce((a, b) => a + b, 0n);
    expect(books.bank).toBe(books.profit + books.donations + books.variance + stillOwed);
    for (const [key, amount] of books.owed) {
      if (!key.startsWith('customer:')) expect(amount, key).toBeLessThan(10_000n);
      else expect(amount, key).toBeGreaterThanOrEqual(0n);
    }
    expect(seen['payout rider'] ?? 0).toBeGreaterThan(0);
    expect(seen['payout bounced'] ?? 0).toBeGreaterThan(0);
  }, 120_000);

  it('never settles a ledger entry of these stores twice, nor leaves one behind unpaid', async () => {
    for (const s of stores) {
      const wallet = await db().wallet.findFirstOrThrow({
        where: ownerAccount('merchant', s.merchantId),
      });
      const open = await db().walletTransaction.aggregate({
        where: { walletId: wallet.id, payoutId: null, settlementItem: null },
        _sum: { amountCentavos: true },
      });
      expect(open._sum.amountCentavos ?? 0n).toBe(wallet.balanceCentavos);
    }
  });
});
