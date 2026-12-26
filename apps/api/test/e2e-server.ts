/**
 * API for browser tests (apps/merchant-web/e2e, apps/waitlist/e2e): the real app on the TEST database, with SMS kept
 * in memory. A second, loopback-only port hands out codes and test set-up. Never used outside tests.
 */
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import './setup.js';
import { DEV_UPLOADS_PATH } from '../src/lib/storage.js';
import { ownerAccount, PlatformAccount, platformAccount } from '../src/modules/ledger/accounts.js';
import { postJournal } from '../src/modules/ledger/journal.js';
import { createSocketEmitter } from '../src/workers/emitter.js';
import { relayOutbox, type RelayDeps } from '../src/workers/outbox-relay.js';
import { ALWAYS_OPEN, fixtures } from './fixtures.js';
import { buildTestApp, testEnv } from './helpers.js';

const PORT = Number(process.env.E2E_API_PORT ?? 4100);
const CONTROL_PORT = PORT + 1;

const dbName = new URL(testEnv().DATABASE_URL).pathname.slice(1);
if (!dbName.endsWith('_test')) throw new Error(`Refusing to run on database "${dbName}"`);

const ctx = await buildTestApp({
  realtime: true,
  env: {
    WEB_PROXY_SECRET: process.env.E2E_WEB_PROXY_SECRET,
    CORS_ORIGINS: process.env.E2E_WEB_ORIGIN,
  },
  // Stands in for Claude: no real calls from tests.
  ai: {
    write: async ({ text }) => ({
      text: `Suggested for: ${text.replace(/\s+/g, ' ')}`,
      outcome: 'ok',
      model: 'e2e',
      inputTokens: 1,
      outputTokens: 1,
      costMicrosUsd: 1,
      durationMs: 1,
    }),
  },
  uploadBase: `http://127.0.0.1:${PORT}${DEV_UPLOADS_PATH}`,
});
const { app, sms } = ctx;
const fx = fixtures(() => ctx);
await app.listen({ host: '127.0.0.1', port: PORT });

/** Live updates as the workers send them, without push messages. */
const noQueue = { add: async () => null } as unknown as RelayDeps['notifications'];
const emitter = createSocketEmitter(testEnv().REDIS_URL);
await app.db.outboxEvent.updateMany({
  where: { processedAt: null },
  data: { processedAt: new Date() },
});
const relay = () =>
  relayOutbox({
    db: app.db,
    emitter,
    notifications: noQueue,
    deadLetter: noQueue as unknown as RelayDeps['deadLetter'],
    log: app.log as RelayDeps['log'],
  })
    .catch((err: unknown) => console.error(err))
    .finally(() => setTimeout(() => void relay(), 300));
void relay();

/** One fixture zone for the whole run: a second one on the same spot would overlap the first. */
let fixtureZone: ReturnType<typeof fx.zone> | null = null;
const zoneOnce = () => (fixtureZone ??= fx.zone());

/** Another store's owner buys `quantity` of a product, through the real cart and checkout. */
async function wholesaleOrder(q: URLSearchParams): Promise<string> {
  const merchantId = q.get('id') ?? '';
  await zoneOnce();
  const buyer = await fx.store({ verified: true });
  const { lat, lng, zoneId } = buyer.merchant;
  await app.db.merchant.update({
    where: { id: merchantId },
    data: { lat, lng, zoneId, storeHours: { deleteMany: {}, create: ALWAYS_OPEN } },
  });
  const { addressId } = await fx.customer();
  await app.db.address.update({ where: { id: addressId }, data: { userId: buyer.ownerId } });
  const post = async (url: string, payload: object) => {
    const res = await app.inject({
      method: 'POST',
      url,
      headers: { authorization: `Bearer ${buyer.ownerAsBuyer}`, 'idempotency-key': randomUUID() },
      payload,
    });
    if (res.statusCode >= 300) throw new Error(`${url}: ${res.body}`);
    return res.json<{ id: string; code: string }>();
  };
  const cart = await post('/v1/carts/items', {
    merchantId,
    productId: q.get('product'),
    quantity: Number(q.get('quantity')),
  });
  return (await post('/v1/orders', { cartId: cart.id, addressId, paymentMethod: 'cod' })).code;
}

/** Moves the store where the fixture customers live, as the fixture stores are, always open. */
async function nearCustomers(merchantId: string): Promise<void> {
  const zone = await zoneOnce();
  await app.db.merchant.update({
    where: { id: merchantId },
    data: {
      zoneId: zone.id,
      lat: fx.center.lat + 200 / 111_320,
      lng: fx.center.lng,
      storeHours: { deleteMany: {}, create: ALWAYS_OPEN },
    },
  });
}

/** A new customer near the store orders `quantity` of a product (cash on delivery). */
async function customerOrder(q: URLSearchParams): Promise<string> {
  const merchantId = q.get('id') ?? '';
  await nearCustomers(merchantId);
  const c = await fx.customer();
  await app.db.user.update({
    where: { id: c.userId },
    data: { firstName: q.get('name') ?? 'Ana' },
  });
  const post = async (url: string, payload: object) => {
    const res = await app.inject({
      method: 'POST',
      url,
      headers: { authorization: `Bearer ${c.token}`, 'idempotency-key': randomUUID() },
      payload,
    });
    if (res.statusCode >= 300) throw new Error(`${url}: ${res.body}`);
    return res.json<{ id: string; code: string }>();
  };
  const cart = await post('/v1/carts/items', {
    merchantId,
    productId: q.get('product'),
    quantity: Number(q.get('quantity') ?? 1),
  });
  const order = await post('/v1/orders', {
    cartId: cart.id,
    addressId: c.addressId,
    paymentMethod: 'cod',
  });
  return JSON.stringify({ ...order, customerToken: c.token });
}

/** A fixture customer with a delivered order at the store rates it; returns the review. */
async function customerReview(q: URLSearchParams): Promise<string> {
  const merchantId = q.get('id') ?? '';
  const c = await fx.customer();
  await app.db.user.update({
    where: { id: c.userId },
    data: { firstName: q.get('name') ?? 'Ana', lastName: 'Cruz' },
  });
  const o = await fx.pastOrder(merchantId, c.userId);
  const res = await app.inject({
    method: 'POST',
    url: '/v1/reviews',
    headers: { authorization: `Bearer ${c.token}` },
    payload: {
      orderId: o.id,
      target: 'merchant',
      rating: Number(q.get('rating') ?? 5),
      ...(q.get('comment') ? { comment: q.get('comment') } : {}),
    },
  });
  if (res.statusCode >= 300) throw new Error(`review: ${res.body}`);
  return res.body;
}

/**
 * With `fund` (centavos): the store moves next to the fixture customers and gets that balance.
 * Otherwise a new customer there (delivering to `barangay`, if given) sees the store's ad at
 * `placement`, taps it and, with `product`, orders that item. Returns the campaign id.
 */
async function adAction(q: URLSearchParams): Promise<string> {
  const merchantId = q.get('id') ?? '';
  if (q.get('fund')) {
    await nearCustomers(merchantId);
    const centavos = Number(q.get('fund'));
    const entry = { type: 'adjustment', description: 'e2e funding' } as const;
    await app.db.$transaction((tx) =>
      postJournal(tx, {
        key: `e2e-fund:${randomUUID()}`,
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
    return 'ok';
  }
  const c = await fx.customer();
  const spot = await app.db.address.findUniqueOrThrow({ where: { id: c.addressId } });
  const headers = { authorization: `Bearer ${c.token}` };
  const call = async (method: 'GET' | 'POST', url: string, payload?: object) => {
    const res = await app.inject({
      method,
      url,
      headers: { ...headers, 'idempotency-key': randomUUID() },
      ...(payload ? { payload } : {}),
    });
    if (res.statusCode >= 300) throw new Error(`${url}: ${res.body}`);
    return res.body ? res.json<Record<string, unknown>>() : {};
  };
  const query = new URLSearchParams({
    lat: String(spot.lat),
    lng: String(spot.lng),
    placement: q.get('placement') ?? 'home_banner',
    limit: '10',
    ...(q.get('barangay') ? { barangay: q.get('barangay') ?? '' } : {}),
  });
  const { items } = (await call('GET', `/v1/ads?${query}`)) as {
    items: { token: string; campaignId: string; store: { id: string } }[];
  };
  const ad = items.find((a) => a.store.id === merchantId);
  if (!ad) throw new Error('The store has no ad here');
  await call('POST', '/v1/ads/impressions', { tokens: [ad.token] });
  await call('POST', '/v1/ads/taps', { token: ad.token });
  const product = q.get('product');
  if (product) {
    const cart = await call('POST', '/v1/carts/items', {
      merchantId,
      productId: product,
      quantity: 1,
    });
    await call('POST', '/v1/orders', {
      cartId: cart.id,
      addressId: c.addressId,
      paymentMethod: 'cod',
    });
  }
  return ad.campaignId;
}

/** Things only an admin or a background job could do, for tests that need them. */
const actions: Record<string, (q: URLSearchParams) => Promise<string | null | undefined>> = {
  '/sms': async (q) => sms.lastCodeFor(q.get('phone') ?? ''),
  /** Waitlist: makes a number's codes `secs` older (resend wait, 15-minute window, expiry). */
  '/age-otp': async (q) => {
    const secs = Number(q.get('secs') ?? 0);
    await app.db.$executeRaw`
      UPDATE otp_requests
      SET created_at = created_at - make_interval(secs => ${secs}),
          expires_at = expires_at - make_interval(secs => ${secs})
      WHERE phone = ${q.get('phone') ?? ''}`;
    return 'ok';
  },
  /** Waitlist: how many funnel events with this name are stored. */
  '/events': async (q) =>
    String(await app.db.waitlistEvent.count({ where: { name: q.get('name') ?? '' } })),
  '/review': customerReview,
  '/activate': async (q) => {
    await app.db.merchant.update({ where: { id: q.get('id') ?? '' }, data: { status: 'active' } });
    return 'ok';
  },
  '/reject': async (q) => {
    const note = q.get('reason') ?? '';
    await app.db.merchant.update({
      where: { id: q.get('id') ?? '' },
      data: {
        status: 'rejected',
        applicationReviewNote: note,
        documents: {
          updateMany: { where: { type: 'bir' }, data: { status: 'rejected', notes: note } },
        },
      },
    });
    return 'ok';
  },
  '/wholesale-order': wholesaleOrder,
  /** A platform flash sale starting in 2 h (join by 1 h), returning its id. */
  '/platform-sale': async (q) => {
    const hour = 3_600_000;
    const now = Date.now();
    const e = await app.db.flashSaleEvent.create({
      data: {
        name: q.get('name') ?? 'Payday sale',
        startsAt: new Date(now + 2 * hour),
        endsAt: new Date(now + 4 * hour),
        joinBy: new Date(now + hour),
        minDiscountBps: Number(q.get('minDiscountBps') ?? 1_500),
      },
    });
    return e.id;
  },
  '/order': customerOrder,
  '/ad': adAction,
  /** `count` fixture customers follow the store; with view=1 each watches its live stories. */
  '/followers': async (q) => {
    const merchantId = q.get('id') ?? '';
    const stories = q.get('view')
      ? await app.db.story.findMany({
          where: { merchantId, expiresAt: { gt: new Date() } },
          select: { id: true },
        })
      : [];
    for (let i = 0; i < Number(q.get('count') ?? 1); i += 1) {
      const c = await fx.customer();
      const call = async (method: 'PUT' | 'POST', url: string) => {
        const res = await app.inject({
          method,
          url,
          headers: { authorization: `Bearer ${c.token}` },
        });
        if (res.statusCode >= 300) throw new Error(`${url}: ${res.body}`);
      };
      await call('PUT', `/v1/stores/${merchantId}/follow`);
      for (const s of stories) await call('POST', `/v1/stories/${s.id}/view`);
    }
    return 'ok';
  },
  '/tag': async (q) => {
    const slug = q.get('slug') ?? '';
    const name = q.get('name') ?? '';
    await app.db.storeTag.upsert({ where: { slug }, update: { name }, create: { slug, name } });
    return 'ok';
  },
  '/notify': async (q) => {
    const user = await app.db.user.findFirstOrThrow({ where: { phone: q.get('phone') } });
    await app.db.notification.create({
      data: { userId: user.id, type: 'system', title: q.get('title') ?? '', body: 'E2E', data: {} },
    });
    return 'ok';
  },
};

createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  Promise.resolve(actions[url.pathname]?.(url.searchParams)).then(
    (out) => res.writeHead(out ? 200 : 404, { 'content-type': 'text/plain' }).end(out ?? ''),
    (err: unknown) => res.writeHead(500).end(String(err)),
  );
}).listen(CONTROL_PORT, '127.0.0.1');
