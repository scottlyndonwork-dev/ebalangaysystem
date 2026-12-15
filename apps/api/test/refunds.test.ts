import { randomUUID } from 'node:crypto';
import type { AdminRefund, MerchantOrder, Wallet } from '@ebalangay/shared';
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
import { dispatchKit, proofPhoto } from './dispatch-kit.js';
import { bearer, fixtures, must } from './fixtures.js';
import { buildTestApp } from './helpers.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
let ctx: Ctx;
const fx = fixtures(() => ctx);
const ADMIN_IP = '10.8.8.8';
const WALLET_SWITCH = 'customer_wallet_enabled';

let zoneId = '';
const { api, db, move, legUrl, riderPost, dropoffOf, pickedUp } = dispatchKit(
  () => ctx,
  fx,
  () => zoneId,
);

let admin = '';
let photo = Buffer.alloc(0);

const setWallet = (value: boolean) =>
  db().platformSetting.upsert({
    where: { key: WALLET_SWITCH },
    update: { value },
    create: { key: WALLET_SWITCH, value },
  });
const orderRow = async (id: string) => must(await db().order.findUnique({ where: { id } }));
const balance = async (a: LedgerAccount) =>
  (await db().wallet.findUnique({ where: { ownerType_ownerId_purpose: a } }))?.balanceCentavos ??
  0n;
const escrow = () => balance(platformAccount(PlatformAccount.ORDER_ESCROW));
const customerToken = (id: string) => fx.tokenFor(id, ['customer'], 'customer');

async function journal(key: string): Promise<Record<string, bigint>> {
  const rows = await db().walletTransaction.findMany({
    where: { journalId: journalIdFor(key) },
    include: { wallet: true },
  });
  return Object.fromEntries(
    rows.map((t) => [
      t.wallet.ownerType === 'platform' ? t.wallet.purpose : t.wallet.ownerType,
      t.amountCentavos,
    ]),
  );
}

const post = (path: string, body: object, key: string = randomUUID()) =>
  api()
    .post(`/v1/admin${path}`)
    .set('x-forwarded-for', ADMIN_IP)
    .set(bearer(admin))
    .set('Idempotency-Key', key)
    .send(body);
const refund = (orderId: string, body: object, key?: string) =>
  post(`/orders/${orderId}/refunds`, { reason: 'Item was missing', ...body }, key);
const created = async (orderId: string, body: object) =>
  (await refund(orderId, body).expect(201)).body as AdminRefund;

/** A COD order delivered by a rider who collected `shortBy` less than the cash due. */
async function delivered(shortBy = 0n, price = 10_000) {
  const j = await pickedUp(1000, undefined, { price });
  const o = await orderRow(j.orderId);
  const req = riderPost(j.r, legUrl(j.job, dropoffOf(j.job, j.orderId), 'deliver'))
    .field('collectedCentavos', String(o.totalCentavos - o.walletAppliedCentavos - shortBy))
    .attach('photo', photo, 'proof.jpg');
  if (shortBy) void req.field('note', 'Customer was short');
  await req.expect(200);
  return { ...j, o: await orderRow(j.orderId), customerId: must(o.customerId) };
}

beforeAll(async () => {
  ctx = await buildTestApp();
  photo = await proofPhoto();
  admin = fx.tokenFor((await fx.user(['admin'])).id, ['admin'], 'admin-web');
});
afterAll(async () => {
  await db().platformSetting.deleteMany({ where: { key: WALLET_SWITCH } });
  if (zoneId) await db().zone.update({ where: { id: zoneId }, data: { isActive: false } });
  await ctx.close();
});
beforeEach(async () => {
  await setWallet(false);
  if (zoneId) await db().zone.update({ where: { id: zoneId }, data: { isActive: false } });
  zoneId = (await fx.zone()).id;
});

describe('manual refunds', () => {
  it('moves money only once ops has sent it, then tells the customer', async () => {
    const { o, customerId } = await delivered();
    const r = await created(o.id, { amountCentavos: 3_000, note: 'internal' });
    expect(r).toMatchObject({ status: 'pending', destination: 'manual', fundedBy: 'platform' });
    expect(await journal(`refund:${r.id}`)).toEqual({});
    expect((await orderRow(o.id)).paymentStatus).toBe('paid');

    const reference = `GC-${randomUUID()}`;
    const done = await post(`/refunds/${r.id}/complete`, { reference }).expect(200);
    expect(done.body).toMatchObject({ status: 'succeeded', reference });
    expect(await journal(`refund:${r.id}`)).toEqual({
      cash_clearing: 3_000n,
      promo_expense: -3_000n,
    });
    await post(`/refunds/${r.id}/complete`, { reference }).expect(409);
    await post(`/refunds/${r.id}/fail`, { note: 'too late' }).expect(409);

    const after = await orderRow(o.id);
    expect(after).toMatchObject({ paymentStatus: 'partially_refunded', version: o.version + 1 });
    const event = must(
      await db().outboxEvent.findFirst({ where: { aggregateId: o.id, version: after.version } }),
    );
    expect(event.push).toMatchObject({ titleKey: 'notifications:refundSent.title' });

    // The customer sees it without the internal note; nobody else can.
    const url = `/v1/orders/${o.id}/refunds`;
    const mine = await api()
      .get(url)
      .set(bearer(customerToken(customerId)))
      .expect(200);
    expect(mine.body.items).toMatchObject([{ id: r.id, reference, reason: 'Item was missing' }]);
    expect(mine.body.items[0]).not.toHaveProperty('note');
    expect(mine.body.items[0]).not.toHaveProperty('fundedBy');
    const other = (await fx.user()).id;
    await api()
      .get(url)
      .set(bearer(customerToken(other)))
      .expect(404);

    // One transfer can't settle two refunds.
    const second = await created(o.id, { amountCentavos: 1_000 });
    await post(`/refunds/${second.id}/complete`, { reference }).expect(409);
    expect(await journal(`refund:${second.id}`)).toEqual({});

    expect(
      await db().auditLog.count({ where: { targetId: r.id, action: { startsWith: 'refund.' } } }),
    ).toBe(2);
  });

  it('never refunds more than was paid, even in parallel', async () => {
    const { o } = await delivered(500n);
    const paid = Number(o.totalCentavos) - 500;
    const over = await refund(o.id, { amountCentavos: paid + 1 }).expect(400);
    expect(over.body.error.details).toMatchObject({ refundableCentavos: paid });

    const both = await Promise.all([
      refund(o.id, { amountCentavos: paid }),
      refund(o.id, { amountCentavos: paid }),
    ]);
    expect(both.map((x) => x.status).sort()).toEqual([201, 400]);

    // A failed refund frees its amount again.
    const first = must(both.find((x) => x.status === 201)).body as AdminRefund;
    await post(`/refunds/${first.id}/fail`, { note: 'Wrong number' }).expect(200);
    const again = await created(o.id, { amountCentavos: paid });
    await post(`/refunds/${again.id}/complete`, { reference: randomUUID() }).expect(200);
    expect((await orderRow(o.id)).paymentStatus).toBe('refunded');

    const list = await api()
      .get(`/v1/admin/refunds?orderId=${o.id}&limit=1`)
      .set('x-forwarded-for', ADMIN_IP)
      .set(bearer(admin))
      .expect(200);
    expect(list.body.items[0]).toMatchObject({ id: first.id, status: 'failed' });
    expect(list.body.nextCursor).toBe(first.id);
  });

  it('is idempotent per key', async () => {
    const { o } = await delivered();
    const key = randomUUID();
    const a = await refund(o.id, { amountCentavos: 1_000 }, key).expect(201);
    const b = await refund(o.id, { amountCentavos: 1_000 }, key).expect(200);
    expect(b.body.id).toBe(a.body.id);
    const c = await refund(o.id, { amountCentavos: 2_000 }, key).expect(409);
    expect(c.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('charges the store or rider at fault, into debt if needed', async () => {
    const { o, s, r: rider } = await delivered();
    const merchant = ownerAccount('merchant', s.merchantId);
    const riderWallet = ownerAccount('rider', rider.riderId);
    const before = { merchant: await balance(merchant), rider: await balance(riderWallet) };

    const byStore = await created(o.id, { amountCentavos: 12_000, fundedBy: 'merchant' });
    await post(`/refunds/${byStore.id}/complete`, { reference: randomUUID() }).expect(200);
    const byRider = await created(o.id, { amountCentavos: 1_000, fundedBy: 'rider' });
    await post(`/refunds/${byRider.id}/complete`, { reference: randomUUID() }).expect(200);

    // More than the ₱100 of items, so all of the commission comes back, and no more.
    const commission = o.commissionCentavos;
    expect(await journal(`refund:${byStore.id}`)).toMatchObject({ revenue: -commission });
    expect(await balance(merchant)).toBe(before.merchant - 12_000n + commission);
    expect(await balance(merchant)).toBeLessThan(0n);
    expect(await balance(riderWallet)).toBe(before.rider - 1_000n);
  });

  it('returns commission and points in step with the items refunded, then stops', async () => {
    const { o, s, customerId } = await delivered(0n, 50_000);
    expect(o.pointsEarned).toBe(5);
    const merchant = ownerAccount('merchant', s.merchantId);
    const points = async () =>
      must(await db().pointsAccount.findUnique({ where: { userId: customerId } })).balance;
    const pay = async (amountCentavos: number, fundedBy: string) => {
      const r = await created(o.id, { amountCentavos, fundedBy });
      await post(`/refunds/${r.id}/complete`, { reference: randomUUID() }).expect(200);
      return r;
    };
    // The platform pays: the store keeps its sale and the platform its commission.
    const ours = await pay(15_000, 'platform');
    expect(await journal(`refund:${ours.id}`)).not.toHaveProperty('merchant');
    expect(await points()).toBe(4); // 30% of 5 points

    const before = await balance(merchant);
    await pay(16_667, 'merchant');
    await pay(16_666, 'merchant');
    expect(await points()).toBe(1);
    const left = Number(o.totalCentavos) - 48_333;
    await pay(left, 'merchant');
    const byStore = 33_333n + BigInt(left);
    const share = byStore < 50_000n ? byStore : 50_000n;
    expect(await balance(merchant)).toBe(
      before - byStore + (o.commissionCentavos * share) / 50_000n,
    );
    expect(await points()).toBe(0);
  });

  it('lets go of points the customer already spent', async () => {
    const { o, customerId } = await delivered(0n, 50_000);
    await db().pointsAccount.update({ where: { userId: customerId }, data: { balance: 2 } });
    const r = await created(o.id, { amountCentavos: 50_000 });
    await post(`/refunds/${r.id}/complete`, { reference: randomUUID() }).expect(200);
    const a = must(await db().pointsAccount.findUnique({ where: { userId: customerId } }));
    expect(a).toMatchObject({ balance: 0, lifetimeEarned: 3 });
    expect(
      await db().pointsTransaction.findFirst({ where: { accountId: a.id, type: 'adjustment' } }),
    ).toMatchObject({ points: -2, balanceAfter: 0, orderId: o.id });
  });

  it('refuses undelivered orders, other roles and a switched-off wallet', async () => {
    const j = await pickedUp();
    await refund(j.orderId, { amountCentavos: 1_000 }).expect(409);
    await api()
      .post(`/v1/admin/orders/${j.orderId}/refunds`)
      .set(bearer(j.s.owner))
      .set('Idempotency-Key', randomUUID())
      .send({ amountCentavos: 1_000, reason: 'mine' })
      .expect(403);
    const { o } = await delivered();
    await refund(o.id, { amountCentavos: 1_000, destination: 'wallet' }).expect(400);
    await refund(o.id, { amountCentavos: 1_000, destination: 'original' }).expect(400);
    await refund(o.id, { amountCentavos: 0 }).expect(400);
  });
});

describe('customer wallet (switched on)', () => {
  /** A customer whose delivered order was refunded `amount` to the wallet. */
  async function funded(amount: number) {
    await setWallet(true);
    const { o, customerId } = await delivered();
    const r = await created(o.id, { amountCentavos: amount, destination: 'wallet' });
    expect(r.status).toBe('succeeded');
    expect(await journal(`refund:${r.id}`)).toEqual({
      customer: BigInt(amount),
      promo_expense: -BigInt(amount),
    });
    const addressId = must(await db().address.findFirst({ where: { userId: customerId } })).id;
    return { customerId, token: customerToken(customerId), addressId };
  }
  type Buyer = Awaited<ReturnType<typeof funded>>;

  async function checkout(b: Buyer, price = 10_000, s?: Awaited<ReturnType<typeof fx.store>>) {
    const store = s ?? (await fx.store());
    const item = await fx.product(store.merchantId, { price });
    const add = (productId: string) =>
      api()
        .post('/v1/carts/items')
        .set(bearer(b.token))
        .send({ merchantId: store.merchantId, productId, quantity: 1 })
        .expect(200);
    const cart = await add(item.id);
    const cartId = (cart.body as { id: string }).id;
    const place = (extra: object = {}) =>
      api()
        .post('/v1/orders')
        .set(bearer(b.token))
        .set('Idempotency-Key', randomUUID())
        .send({
          cartId,
          addressId: b.addressId,
          paymentMethod: 'cod',
          useWallet: true,
          ...extra,
        });
    return { store, cartId, add, place };
  }
  const wallet = (id: string) => balance(ownerAccount('customer', id));

  it('pays part of a COD order and settles it on delivery', async () => {
    const b = await funded(4_000);
    const c = await checkout(b);
    const quote = await api()
      .get(`/v1/carts/${c.cartId}/quote?useWallet=true&addressId=${b.addressId}`)
      .set(bearer(b.token))
      .expect(200);
    expect(quote.body.cart.pricing.walletAppliedCentavos).toBe(4_000);

    const held = await escrow();
    const placed = (await c.place().expect(201)).body as MerchantOrder;
    expect(placed.pricing).toMatchObject({
      walletAppliedCentavos: 4_000,
      amountDueCentavos: placed.pricing.totalCentavos - 4_000,
    });
    expect(await wallet(b.customerId)).toBe(0n);
    expect(await escrow()).toBe(held + 4_000n);

    await db().order.update({ where: { id: placed.id }, data: { status: 'rider_nearby' } });
    await db().$transaction((tx) =>
      transitionOrder(tx, {
        orderId: placed.id,
        to: 'delivered',
        actor: 'admin',
        actorUserId: null,
      }),
    );
    expect(await escrow()).toBe(held);

    const view = await api().get('/v1/me/wallet').set(bearer(b.token)).expect(200);
    expect(view.body as Wallet).toMatchObject({ enabled: true, balanceCentavos: 0 });
    const tx = await api().get('/v1/me/wallet/transactions').set(bearer(b.token)).expect(200);
    expect(
      tx.body.items.map((t: { type: string; amountCentavos: number }) => [
        t.type,
        t.amountCentavos,
      ]),
    ).toEqual([
      ['payment', -4_000],
      ['refund', 4_000],
    ]);
  });

  it('gives the wallet part back when the order is cancelled', async () => {
    const b = await funded(4_000);
    const c = await checkout(b);
    const placed = (await c.place().expect(201)).body as MerchantOrder;
    await move(placed.id, 'confirmed', 'merchant');
    await move(placed.id, 'preparing', 'merchant');
    const cancelled = await db().$transaction((tx) =>
      transitionOrder(tx, {
        orderId: placed.id,
        to: 'cancelled',
        actor: 'customer',
        actorUserId: null,
      }),
    );
    const comp = cancelled.cancellationCompensationCentavos;
    expect(comp).toBeGreaterThan(0n);
    expect(await journal(`order:${placed.id}:cancelled`)).toEqual({
      customer: 4_000n,
      order_escrow: -4_000n,
      merchant: comp,
      promo_expense: -comp,
    });
    expect(await wallet(b.customerId)).toBe(4_000n);
  });

  it('returns the excess when a dropped item makes the order cheaper than the wallet part', async () => {
    const b = await funded(9_000);
    const s = await fx.store();
    const c = await checkout(b, 30_000, s);
    const cheap = await fx.product(s.merchantId, { price: 100 });
    await c.add(cheap.id);
    // Fees alone stay below ₱90, so dropping the ₱300 item leaves wallet money over.
    const placed = (await c.place().expect(201)).body as MerchantOrder;
    expect(placed.pricing.walletAppliedCentavos).toBe(9_000);
    const item = must(placed.items.find((i) => i.lineTotalCentavos === 30_000));
    const proposed = await api()
      .post(`${s.base}/orders/${placed.id}/replacements`)
      .set(bearer(s.owner))
      .send({ orderItemId: item.id, productId: cheap.id })
      .expect((r) => expect(r.status).toBeLessThan(300));
    const after = (
      await api()
        .post(
          `/v1/orders/${placed.id}/replacements/${(proposed.body as MerchantOrder).replacements[0]?.id}/respond`,
        )
        .set(bearer(b.token))
        .send({ accept: false })
        .expect(200)
    ).body as MerchantOrder;
    const total = after.pricing.totalCentavos;
    expect(total).toBeLessThan(9_000);
    expect(after.pricing).toMatchObject({ walletAppliedCentavos: total, amountDueCentavos: 0 });
    expect(await wallet(b.customerId)).toBe(9_000n - BigInt(total));
  });

  it('spends the same money once when two checkouts race', async () => {
    const b = await funded(4_000);
    const [one, two] = [await checkout(b), await checkout(b)];
    const res = await Promise.all([one.place(), two.place()]);
    const applied = res
      .filter((r) => r.status === 201)
      .map((r) => (r.body as MerchantOrder).pricing.walletAppliedCentavos);
    expect(applied.reduce((a, x) => a + x, 0)).toBe(4_000);
    for (const r of res.filter((x) => x.status !== 201)) {
      expect(r.body.error.code).toBe('INSUFFICIENT_BALANCE');
    }
    expect(await wallet(b.customerId)).toBe(0n);
  });

  it('is refused at checkout while switched off, but held money still comes back', async () => {
    const b = await funded(4_000);
    const c = await checkout(b);
    const placed = (await c.place().expect(201)).body as MerchantOrder;
    await setWallet(false);
    const off = await (await checkout(b)).place().expect(400);
    expect(off.body.error.code).toBe('VALIDATION_FAILED');
    await api()
      .post(`/v1/orders/${placed.id}/cancel`)
      .set(bearer(b.token))
      .send({ reason: 'Changed my mind', version: placed.version })
      .expect(200);
    expect(await wallet(b.customerId)).toBe(4_000n);
    const view = await api().get('/v1/me/wallet').set(bearer(b.token)).expect(200);
    expect(view.body).toMatchObject({ enabled: false, balanceCentavos: 4_000 });
  });
});

it('keeps the whole ledger balanced', async () => {
  expect(await verifyLedger(db())).toMatchObject({ ok: true });
});
