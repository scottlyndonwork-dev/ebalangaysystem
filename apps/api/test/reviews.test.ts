import type {
  OrderReview,
  RatingSummary,
  Review,
  ReviewFlag,
  UploadedPhoto,
} from '@ebalangay/shared';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, fixtures, must } from './fixtures.js';
import { buildTestApp } from './helpers.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
let ctx: Ctx;
const fx = fixtures(() => ctx);
const api = () => request(ctx.app.server);
const db = () => ctx.app.db;
type Customer = Awaited<ReturnType<typeof fx.customer>>;
type Store = Awaited<ReturnType<typeof fx.store>>;

let admin = '';
const asAdmin = (method: 'get' | 'post', path: string) =>
  api()[method](`/v1/admin${path}`).set('x-forwarded-for', '10.8.8.9').set(bearer(admin));
const rate = (c: { token: string }, body: object) =>
  api().post('/v1/reviews').set(bearer(c.token)).send(body);
const merchantRow = async (s: Store) =>
  must(await db().merchant.findUnique({ where: { id: s.merchantId } }));

/** Rates a fresh delivered order of `s`; returns the review. */
async function reviewed(s: Store, rating: number, extra: object = {}, c?: Customer) {
  const by = c ?? (await fx.customer());
  const o = await fx.pastOrder(s.merchantId, by.userId);
  const res = await rate(by, { orderId: o.id, target: 'merchant', rating, ...extra }).expect(201);
  return { by, o, review: res.body as OrderReview };
}

beforeAll(async () => {
  ctx = await buildTestApp();
  admin = fx.tokenFor((await fx.user(['admin'])).id, ['admin'], 'admin-web');
  await fx.zone();
});
afterAll(() => ctx.close());

describe('rating an order', () => {
  it('rates store and rider once each and updates their averages', async () => {
    const s = await fx.store();
    const r = await fx.rider();
    const c = await fx.customer();
    await db().user.update({
      where: { id: c.userId },
      data: { firstName: 'Ana', lastName: 'Reyes' },
    });
    const o = await fx.pastOrder(s.merchantId, c.userId, { riderId: r.riderId });

    const body = { orderId: o.id, target: 'merchant', rating: 4, comment: ' Sarap! ' };
    const res = await rate(c, body).expect(201);
    expect(res.body).toMatchObject({
      authorName: 'Ana R.',
      targetId: s.merchantId,
      rating: 4,
      comment: 'Sarap!',
      orderCode: o.code,
      isHidden: false,
    });
    await rate(c, body).expect(409);
    await rate(c, { orderId: o.id, target: 'rider', rating: 5 }).expect(201);

    expect(await merchantRow(s)).toMatchObject({ ratingCount: 1 });
    expect(Number((await merchantRow(s)).ratingAverage)).toBe(4);
    const rider = must(await db().rider.findUnique({ where: { id: r.riderId } }));
    expect([Number(rider.ratingAverage), rider.ratingCount]).toEqual([5, 1]);

    const event = must(
      await db().outboxEvent.findFirst({
        where: { aggregateId: (res.body as OrderReview).id },
      }),
    );
    expect(event.push).toMatchObject({
      titleKey: 'notifications:newReview.title',
      userIds: expect.arrayContaining([s.ownerId]),
      app: 'merchant',
    });

    const mine = await api().get(`/v1/reviews?orderId=${o.id}`).set(bearer(c.token)).expect(200);
    expect((mine.body as { items: unknown[] }).items).toHaveLength(2);

    // The rider reads the rating without the name or the order.
    const seen = await api().get('/v1/rider/reviews').set(bearer(r.token)).expect(200);
    const [item] = (seen.body as { items: Record<string, unknown>[] }).items;
    expect(Object.keys(must(item)).sort()).toEqual(['comment', 'createdAt', 'id', 'rating']);
  });

  it('allows only the customer, only after delivery, only for 30 days', async () => {
    const s = await fx.store();
    const c = await fx.customer();
    const other = await fx.customer();
    const done = await fx.pastOrder(s.merchantId, c.userId);
    const body = (orderId: string, target = 'merchant') => ({ orderId, target, rating: 5 });

    await api().post('/v1/reviews').send(body(done.id)).expect(401);
    await rate(other, body(done.id)).expect(404);
    await rate(c, body(done.id, 'rider')).expect(400);
    await rate(c, { ...body(done.id), rating: 6 }).expect(400);

    const open = await fx.pastOrder(s.merchantId, c.userId, { status: 'preparing' });
    await rate(c, body(open.id)).expect(409);
    const old = await fx.pastOrder(s.merchantId, c.userId, {
      deliveredAt: new Date(Date.now() - 31 * 86_400_000),
    });
    await rate(c, body(old.id)).expect(409);

    // Staff can't rate their own store.
    const own = await fx.pastOrder(s.merchantId, s.ownerId);
    await rate({ token: s.ownerAsBuyer }, body(own.id)).expect(403);
    expect((await merchantRow(s)).ratingCount).toBe(0);
  });

  it('counts every review when many arrive at once', async () => {
    const s = await fx.store();
    const ratings = [1, 2, 3, 4, 5, 5, 4, 3];
    await Promise.all(ratings.map((n) => reviewed(s, n)));
    const m = await merchantRow(s);
    expect([Number(m.ratingAverage), m.ratingCount]).toEqual([3.38, 8]);
    const sum = await api().get(`/v1/stores/${s.merchantId}/reviews/summary`).expect(200);
    expect(sum.body as RatingSummary).toEqual({
      average: 3.38,
      count: 8,
      stars: { 1: 1, 2: 1, 3: 2, 4: 2, 5: 2 },
    });
  });
});

describe('review photos', () => {
  it('strips metadata and accepts only the caller’s own uploads', async () => {
    const s = await fx.store();
    const c = await fx.customer();
    const jpg = await sharp({
      create: { width: 40, height: 40, channels: 3, background: '#a33' },
    })
      .withExif({ IFD0: { Copyright: 'secret-place' } })
      .jpeg()
      .toBuffer();
    expect(jpg.includes('secret-place')).toBe(true);
    const up = (
      await api()
        .post('/v1/reviews/photos')
        .set(bearer(c.token))
        .attach('file', jpg, 'a.jpg')
        .expect(201)
    ).body as UploadedPhoto;
    const stored = must(ctx.storage.objects.get(`public/${up.fileKey}`));
    expect(stored.contentType).toBe('image/webp');
    expect(stored.body.includes('secret-place')).toBe(false);

    const { review } = await reviewed(s, 5, { photoFileKeys: [up.fileKey] }, c);
    expect(review.photoUrls).toEqual([up.url]);

    const thief = await fx.customer();
    const o = await fx.pastOrder(s.merchantId, thief.userId);
    const steal = { orderId: o.id, target: 'merchant', rating: 5 };
    await rate(thief, { ...steal, photoFileKeys: [up.fileKey] }).expect(400);
    await rate(thief, {
      ...steal,
      photoFileKeys: [`reviews/${thief.userId}/never-uploaded.webp`],
    }).expect(400);

    await reviewed(s, 3);
    const list = async (q: string) =>
      (
        (await api().get(`/v1/stores/${s.merchantId}/reviews${q}`).expect(200)).body as {
          items: Review[];
        }
      ).items;
    expect(await list('?withPhotos=true')).toHaveLength(1);
    expect(await list('?rating=3')).toHaveLength(1);
    const all = await list('');
    expect(all).toHaveLength(2);
    for (const r of all) {
      expect(r).not.toHaveProperty('orderId');
      expect(r).not.toHaveProperty('authorId');
    }
  });

  it('refuses files that are not images', async () => {
    const c = await fx.customer();
    await api()
      .post('/v1/reviews/photos')
      .set(bearer(c.token))
      .attach('file', Buffer.from('not an image'), 'a.jpg')
      .expect(400);
  });
});

describe('store replies', () => {
  it('needs orders.manage, stays inside the store and notifies once', async () => {
    const s = await fx.store();
    const rival = await fx.store();
    const { by, review } = await reviewed(s, 2);
    const reply = (base: string, token: string, text: string) =>
      api().put(`${base}/reviews/${review.id}/reply`).set(bearer(token)).send({ reply: text });

    await reply(s.base, s.kitchen, 'No').expect(403);
    await reply(rival.base, rival.owner, 'No').expect(404);
    const waiting = () =>
      api().get(`${s.base}/reviews?unanswered=true`).set(bearer(s.kitchen)).expect(200);
    expect(((await waiting()).body as { items: unknown[] }).items).toHaveLength(1);
    await reply(s.base, s.owner, 'Sorry po').expect(200);
    const res = await reply(s.base, s.owner, 'Sorry po, babawi kami').expect(200);
    expect(res.body).toMatchObject({ merchantReply: 'Sorry po, babawi kami' });
    expect(((await waiting()).body as { items: unknown[] }).items).toHaveLength(0);

    const events = await db().outboxEvent.findMany({
      where: { aggregateId: review.id, version: 1 },
    });
    expect(new Set(events.map((e) => (e.push as { dedupeKey: string }).dedupeKey)).size).toBe(1);
    expect(events[0]?.push).toMatchObject({ userIds: [by.userId], app: 'customer' });

    const others = await api().get(`${rival.base}/reviews`).set(bearer(rival.owner)).expect(200);
    expect((others.body as { items: unknown[] }).items).toHaveLength(0);
  });
});

describe('reported reviews', () => {
  it('lets an admin hide a review, which changes the rating, and restore it', async () => {
    const s = await fx.store();
    await reviewed(s, 5);
    const bad = await reviewed(s, 1);
    const url = `/v1/reviews/${bad.review.id}/flag`;
    const flag = (token: string) =>
      api().post(url).set(bearer(token)).send({ reason: 'abusive', note: 'Bad words' });
    await flag(bad.by.token).expect(409);
    await flag(s.owner).expect(204);
    await flag(s.owner).expect(204);

    const flags = await db().reviewFlag.findMany({ where: { reviewId: bad.review.id } });
    expect(flags).toHaveLength(1);
    const queue = await asAdmin('get', '/review-flags?limit=100').expect(200);
    const mine = (queue.body as { items: ReviewFlag[] }).items.find(
      (f) => f.review.id === bad.review.id,
    );
    expect(mine).toMatchObject({ reason: 'abusive', status: 'open', reporterId: s.ownerId });

    const moderate = (hidden: boolean) =>
      asAdmin('post', `/reviews/${bad.review.id}/moderate`).send({ hidden, note: 'Checked' });
    await api()
      .post(`/v1/admin/reviews/${bad.review.id}/moderate`)
      .set('x-forwarded-for', '10.8.8.9')
      .set(bearer(s.owner))
      .send({ hidden: true, note: 'Checked' })
      .expect(403);
    await moderate(true).expect(200);
    let m = await merchantRow(s);
    expect([Number(m.ratingAverage), m.ratingCount]).toEqual([5, 1]);
    expect(
      must(await db().reviewFlag.findFirst({ where: { reviewId: bad.review.id } })).status,
    ).toBe('upheld');
    const shown = await api().get(`/v1/stores/${s.merchantId}/reviews`).expect(200);
    expect((shown.body as { items: unknown[] }).items).toHaveLength(1);
    await flag(s.owner).expect(404);

    await moderate(false).expect(200);
    m = await merchantRow(s);
    expect([Number(m.ratingAverage), m.ratingCount]).toEqual([3, 2]);
    expect(
      await db().auditLog.count({
        where: { targetId: bad.review.id, action: { in: ['review.hide', 'review.keep'] } },
      }),
    ).toBe(2);
  });

  it('lets only the rider report a rider review', async () => {
    const s = await fx.store();
    const r = await fx.rider();
    const c = await fx.customer();
    const o = await fx.pastOrder(s.merchantId, c.userId, { riderId: r.riderId });
    const res = await rate(c, { orderId: o.id, target: 'rider', rating: 1 }).expect(201);
    const url = `/v1/reviews/${(res.body as OrderReview).id}/flag`;
    await api().post(url).set(bearer(s.owner)).send({ reason: 'fake' }).expect(404);
    await api().post(url).set(bearer(r.token)).send({ reason: 'fake' }).expect(204);
  });
});
