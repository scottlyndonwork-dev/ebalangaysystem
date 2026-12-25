import { randomUUID } from 'node:crypto';
import type { AdCampaign, AdOptions, AdPerformance, PublicAd } from '@ebalangay/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adTick } from '../src/modules/ads/service.js';
import { signAdToken } from '../src/modules/ads/token.js';
import { ownerAccount, PlatformAccount, platformAccount } from '../src/modules/ledger/accounts.js';
import { postJournal } from '../src/modules/ledger/journal.js';
import { bearer, fixtures, must } from './fixtures.js';
import { buildTestApp } from './helpers.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
let ctx: Ctx;
const fx = fixtures(() => ctx);
const api = () => request(ctx.app.server);
const db = () => ctx.app.db;
type Store = Awaited<ReturnType<typeof fx.store>>;
type Customer = Awaited<ReturnType<typeof fx.customer>>;

let zoneId = '';
beforeAll(async () => {
  ctx = await buildTestApp();
  zoneId = (await fx.zone()).id;
});
afterAll(async () => ctx.close());

const BID = 1_000;
const hour = 3_600_000;

/** Moves money into (or out of) the store's main wallet. */
async function fund(merchantId: string, centavos: number) {
  const entry = { type: 'adjustment', description: 'test funding' } as const;
  await db().$transaction((tx) =>
    postJournal(tx, {
      key: `test-fund:${randomUUID()}`,
      entries: [
        { ...entry, account: ownerAccount('merchant', merchantId), amountCentavos: centavos },
        {
          ...entry,
          account: platformAccount(PlatformAccount.CASH_CLEARING),
          amountCentavos: -centavos,
        },
      ],
    }),
  );
}
const balance = async (merchantId: string) =>
  Number(
    (
      await db().wallet.findFirst({
        where: { ownerType: 'merchant', ownerId: merchantId, purpose: 'main' },
      })
    )?.balanceCentavos ?? 0,
  );

const create = (s: Store, over: object = {}) =>
  api()
    .post(`${s.base}/ad-campaigns`)
    .set(bearer(s.owner))
    .send({
      name: 'Lechon week',
      headline: 'Crispy lechon near you',
      placement: 'home_banner',
      budgetCentavos: 20_000,
      bidCentavos: BID,
      startsAt: new Date(Date.now() - 60_000).toISOString(),
      endsAt: new Date(Date.now() + 7 * 24 * hour).toISOString(),
      ...over,
    });
const act = (s: Store, id: string, action: 'activate' | 'pause' | 'end') =>
  api().post(`${s.base}/ad-campaigns/${id}/${action}`).set(bearer(s.owner));
const one = async (s: Store, id: string) =>
  (await api().get(`${s.base}/ad-campaigns/${id}`).set(bearer(s.owner)).expect(200))
    .body as AdCampaign;

/** A funded store with a running ad. */
async function running(over: object = {}, funds = 50_000) {
  const s = await fx.store();
  await fund(s.merchantId, funds);
  const ad = (await create(s, over).expect(201)).body as AdCampaign;
  await act(s, ad.id, 'activate').expect(200);
  return { s, ad };
}

async function spotOf(c: Customer) {
  const a = must(await db().address.findUnique({ where: { id: c.addressId } }));
  return { lat: a.lat, lng: a.lng };
}
async function served(c: Customer, query: object = {}) {
  const res = await api()
    .get('/v1/ads')
    .query({ ...(await spotOf(c)), placement: 'home_banner', limit: 10, ...query })
    .expect(200);
  return (res.body as { items: PublicAd[] }).items;
}
async function adFor(c: Customer, campaignId: string, query: object = {}) {
  return must((await served(c, query)).find((a) => a.campaignId === campaignId));
}
const tap = (token: string, auth: string) =>
  api().post('/v1/ads/taps').set(bearer(auth)).send({ token });

describe('ad campaigns (store side)', () => {
  it('lists areas with barangays, validates, and needs balance to launch', async () => {
    const s = await fx.store();
    const options = (
      await api().get(`${s.base}/ad-campaigns/options`).set(bearer(s.owner)).expect(200)
    ).body as AdOptions;
    expect(options).toMatchObject({ minBidCentavos: 500, ownZoneId: zoneId, balanceCentavos: 0 });
    expect(options.zones.find((z) => z.id === zoneId)?.barangays).toContain('Test');

    await create(s, { bidCentavos: 100 }).expect(400);
    await create(s, { budgetCentavos: 600, bidCentavos: 700 }).expect(400);
    await create(s, { zoneIds: [randomUUID()] }).expect(400);
    await api().get(`${s.base}/ad-campaigns`).set(bearer(s.kitchen)).expect(403);

    const ad = (await create(s).expect(201)).body as AdCampaign;
    expect(ad).toMatchObject({ status: 'draft', pausedReason: null });
    expect(ad.stats).toMatchObject({ impressions: 0, taps: 0, costPerOrderCentavos: null });
    await act(s, ad.id, 'activate').expect(422);

    await fund(s.merchantId, 5_000);
    expect((await act(s, ad.id, 'activate').expect(200)).body).toMatchObject({ status: 'active' });
    expect((await act(s, ad.id, 'pause').expect(200)).body).toMatchObject({
      status: 'paused',
      pausedReason: 'store',
    });
    await act(s, ad.id, 'activate').expect(200);
    await api()
      .patch(`${s.base}/ad-campaigns/${ad.id}`)
      .set(bearer(s.owner))
      .send({ placement: 'search_top' })
      .expect(409);
    const edited = await api()
      .patch(`${s.base}/ad-campaigns/${ad.id}`)
      .set(bearer(s.owner))
      .send({ bidCentavos: 1_500, barangays: ['Test'] })
      .expect(200);
    expect(edited.body).toMatchObject({ bidCentavos: 1_500, barangays: ['Test'] });

    expect((await act(s, ad.id, 'end').expect(200)).body).toMatchObject({ status: 'ended' });
    await act(s, ad.id, 'activate').expect(409);
    const ended = await api()
      .get(`${s.base}/ad-campaigns`)
      .query({ status: 'ended' })
      .set(bearer(s.owner))
      .expect(200);
    expect((ended.body as { items: AdCampaign[] }).items.map((a) => a.id)).toEqual([ad.id]);
  });
});

describe('serving, views and taps', () => {
  it('serves by placement and barangay, counts views once and charges one tap per day', async () => {
    const { s, ad } = await running();
    const other = await running({ barangays: ['Somewhere Else'] });
    const c = await fx.customer();

    expect((await served(c, { placement: 'search_top' })).map((a) => a.campaignId)).not.toContain(
      ad.id,
    );
    const shown = await adFor(c, ad.id, { barangay: 'test' });
    expect(shown).toMatchObject({ headline: 'Crispy lechon near you', placement: 'home_banner' });
    expect(shown.store).toMatchObject({ id: s.merchantId, isOpen: true });
    // Aimed at another barangay: hidden here, and without a barangay.
    expect((await served(c, { barangay: 'Test' })).map((a) => a.campaignId)).not.toContain(
      other.ad.id,
    );
    expect((await served(c)).map((a) => a.campaignId)).not.toContain(other.ad.id);
    expect((await served(c, { barangay: 'somewhere else' })).map((a) => a.campaignId)).toContain(
      other.ad.id,
    );

    await api()
      .post('/v1/ads/impressions')
      .send({ tokens: [shown.token] })
      .expect(204);
    await api()
      .post('/v1/ads/impressions')
      .set(bearer(c.token))
      .send({ tokens: [shown.token, 'x'.repeat(40)] })
      .expect(204);

    const before = await balance(s.merchantId);
    const res = await tap(shown.token, c.token).expect(200);
    expect(res.body).toEqual({ merchantId: s.merchantId, slug: s.merchant.slug });
    expect(await balance(s.merchantId)).toBe(before - BID);
    // Same customer again today, and the store's own owner: free.
    await tap((await adFor(c, ad.id)).token, c.token).expect(200);
    await tap((await adFor(c, ad.id)).token, s.ownerAsBuyer).expect(200);
    expect(await balance(s.merchantId)).toBe(before - BID);

    const stats = (await one(s, ad.id)).stats;
    expect(stats).toEqual({
      impressions: 1,
      taps: 3,
      paidTaps: 1,
      orders: 0,
      spentCentavos: BID,
      costPerOrderCentavos: null,
    });

    const forged = signAdToken('not-the-secret-not-the-secret-123', {
      campaignId: ad.id,
      zoneId,
      barangay: null,
    });
    await tap(forged, c.token).expect(400);
    await api().post('/v1/ads/taps').send({ token: shown.token }).expect(401);
  });

  it('pauses when the budget is spent or the balance runs out, and resumes with balance', async () => {
    const big = 5_000;
    const { s, ad } = await running({ budgetCentavos: 2 * big, bidCentavos: big });
    const [a, b, c] = [await fx.customer(), await fx.customer(), await fx.customer()];
    await tap((await adFor(a, ad.id)).token, a.token).expect(200);
    const token = (await adFor(b, ad.id)).token;
    await tap(token, b.token).expect(200);
    expect(await one(s, ad.id)).toMatchObject({
      status: 'paused',
      pausedReason: 'budget',
      stats: { paidTaps: 2, spentCentavos: 2 * big },
    });
    expect((await served(c)).map((x) => x.campaignId)).not.toContain(ad.id);
    // A token served before the pause: recorded, not charged.
    await tap(token, c.token).expect(200);
    expect((await one(s, ad.id)).stats).toMatchObject({ taps: 3, paidTaps: 2 });
    await act(s, ad.id, 'activate').expect(409);

    const poor = await running({}, BID + 1);
    await fund(poor.s.merchantId, -(BID + 1) + 10);
    await tap((await adFor(a, poor.ad.id)).token, a.token).expect(200);
    expect(await one(poor.s, poor.ad.id)).toMatchObject({
      status: 'paused',
      pausedReason: 'balance',
      stats: { paidTaps: 0 },
    });
    await adTick(db());
    expect((await one(poor.s, poor.ad.id)).status).toBe('paused');
    await fund(poor.s.merchantId, 5 * BID);
    await adTick(db());
    expect(await one(poor.s, poor.ad.id)).toMatchObject({ status: 'active', pausedReason: null });

    await db().adCampaign.update({
      where: { id: poor.ad.id },
      data: { endsAt: new Date(Date.now() - 1_000), startsAt: new Date(Date.now() - hour) },
    });
    expect((await one(poor.s, poor.ad.id)).status).toBe('ended');
    await adTick(db());
    expect((await db().adCampaign.findUnique({ where: { id: poor.ad.id } }))?.status).toBe('ended');
  });

  it('credits an order placed within a day of a tap', async () => {
    const { s, ad } = await running();
    const p = await fx.product(s.merchantId, { price: 15_000 });
    const c = await fx.customer();
    await tap((await adFor(c, ad.id)).token, c.token).expect(200);

    const cart = await api()
      .post('/v1/carts/items')
      .set(bearer(c.token))
      .send({ merchantId: s.merchantId, productId: p.id, quantity: 1 })
      .expect(200);
    await api()
      .post('/v1/orders')
      .set(bearer(c.token))
      .set('Idempotency-Key', randomUUID())
      .send({ cartId: cart.body.id, addressId: c.addressId, paymentMethod: 'cod' })
      .expect(201);

    const perf = (
      await api()
        .get(`${s.base}/ad-campaigns/${ad.id}/performance`)
        .set(bearer(s.owner))
        .expect(200)
    ).body as AdPerformance;
    expect(perf.totals).toMatchObject({ orders: 1, paidTaps: 1, costPerOrderCentavos: BID });
    expect(perf.days.at(-1)).toMatchObject({ taps: 1, orders: 1, spentCentavos: BID });

    // A customer who never tapped brings no credit.
    const other = await fx.customer();
    const cart2 = await api()
      .post('/v1/carts/items')
      .set(bearer(other.token))
      .send({ merchantId: s.merchantId, productId: p.id, quantity: 1 })
      .expect(200);
    await api()
      .post('/v1/orders')
      .set(bearer(other.token))
      .set('Idempotency-Key', randomUUID())
      .send({ cartId: cart2.body.id, addressId: other.addressId, paymentMethod: 'cod' })
      .expect(201);
    expect((await one(s, ad.id)).stats.orders).toBe(1);
  });
});
