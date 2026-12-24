import type { FeedStory, PublicStory, Story, UploadedPhoto } from '@ebalangay/shared';
import request from 'supertest';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expireStories } from '../src/modules/stories/expiry.js';
import { bearer, fixtures } from './fixtures.js';
import { buildTestApp } from './helpers.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
let ctx: Ctx;
const fx = fixtures(() => ctx);
const api = () => request(ctx.app.server);
const db = () => ctx.app.db;
type Store = Awaited<ReturnType<typeof fx.store>>;
type Customer = Awaited<ReturnType<typeof fx.customer>>;

const HOUR = 3_600_000;
let jpg: Buffer;

beforeAll(async () => {
  ctx = await buildTestApp();
  await fx.zone();
  jpg = await sharp({ create: { width: 40, height: 40, channels: 3, background: '#c33' } })
    .jpeg()
    .toBuffer();
});
afterAll(async () => ctx.close());

const upload = async (s: Store) =>
  (
    await api()
      .post(`${s.base}/stories/photo`)
      .set(bearer(s.owner))
      .attach('file', jpg, 'a.jpg')
      .expect(201)
  ).body as UploadedPhoto;
const post = (s: Store, body: object, token = s.owner) =>
  api().post(`${s.base}/stories`).set(bearer(token)).send(body);
async function photoStory(s: Store, extra: object = {}) {
  const { fileKey } = await upload(s);
  const res = await post(s, { mediaType: 'image', mediaFileKey: fileKey, ...extra }).expect(201);
  return { ...(res.body as Story), fileKey };
}
const follow = (s: Store, c: Customer) =>
  api().put(`/v1/stores/${s.merchantId}/follow`).set(bearer(c.token)).expect(200);
const feed = async (c: Customer, query = '') =>
  (await api().get(`/v1/me/feed${query}`).set(bearer(c.token)).expect(200)).body as {
    items: FeedStory[];
    nextCursor: string | null;
  };
const pushes = (storyId: string) => db().outboxEvent.findMany({ where: { aggregateId: storyId } });

describe('posting', () => {
  it('shows a photo for 24 hours in the store and the followers feed', async () => {
    const [s, other, c] = [await fx.store(), await fx.store(), await fx.customer()];
    await follow(s, c);
    const product = await fx.product(s.merchantId);
    const story = await photoStory(s, { caption: 'Bag-ong luto', productId: product.id });
    await photoStory(other);
    expect(Date.parse(story.expiresAt) - Date.parse(story.createdAt)).toBe(24 * HOUR);
    expect(story).toMatchObject({ viewCount: 0, caption: 'Bag-ong luto', productId: product.id });
    // Re-encoded, so no GPS data from the phone's photo is published.
    expect(ctx.storage.objects.get(`public/${story.fileKey}`)?.contentType).toBe('image/webp');

    const pub = await api().get(`/v1/stores/${s.merchantId}/stories`).expect(200);
    const items = (pub.body as { items: PublicStory[] }).items;
    expect(items.map((i) => i.id)).toEqual([story.id]);
    expect(items[0]).not.toHaveProperty('viewCount');
    expect((await feed(c)).items).toMatchObject([
      { id: story.id, seen: false, store: { id: s.merchantId, name: s.merchant.name } },
    ]);
  });

  it('takes an uploaded video, and only the kind of file it says', async () => {
    const s = await fx.store();
    const ask = (body: object) =>
      api().post(`${s.base}/stories/video`).set(bearer(s.owner)).send(body);
    await ask({ contentType: 'video/mp4', sizeBytes: 31 * 1024 * 1024 }).expect(400);
    await ask({ contentType: 'text/html', sizeBytes: 10 }).expect(400);
    const { fileKey } = (await ask({ contentType: 'video/mp4', sizeBytes: 3 }).expect(200))
      .body as { fileKey: string };
    const body = { mediaType: 'video', mediaFileKey: fileKey };
    await post(s, body).expect(400); // not uploaded yet
    await ctx.storage.put('public', fileKey, Buffer.from('mp4'), 'video/mp4');
    await post(s, { ...body, mediaType: 'image' }).expect(400);
    await post(s, body).expect(201);
    await post(s, body).expect(409); // one file, one story
  });

  it("refuses other stores' files and items, staff without permission, closed stores", async () => {
    const [s, other] = [await fx.store(), await fx.store()];
    const theirs = await upload(other);
    await post(s, { mediaType: 'image', mediaFileKey: theirs.fileKey }).expect(400);
    const mine = { mediaType: 'image', mediaFileKey: (await upload(s)).fileKey };
    const product = await fx.product(other.merchantId);
    await post(s, { ...mine, productId: product.id }).expect(400);
    await post(s, mine, s.kitchen).expect(403);
    await post(s, mine, other.owner).expect(403);
    await db().merchant.update({ where: { id: s.merchantId }, data: { status: 'suspended' } });
    expect((await post(s, mine)).status).toBeGreaterThanOrEqual(400);
    expect(await db().story.count({ where: { merchantId: s.merchantId } })).toBe(0);
  });
});

describe('telling followers', () => {
  it('pushes once every 4 hours, even when the story is taken down', async () => {
    const [s, c] = [await fx.store(), await fx.customer()];
    await follow(s, c);
    const files = [await upload(s), await upload(s)];
    const both = await Promise.all(
      files.map((f) => post(s, { mediaType: 'image', mediaFileKey: f.fileKey }).expect(201)),
    );
    const ids = both.map((r) => (r.body as Story).id);
    const sent = (await Promise.all(ids.map(pushes))).flat();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.push).toMatchObject({
      userIds: [c.userId],
      params: { store: s.merchant.name },
    });

    const pushed = sent[0]?.aggregateId ?? '';
    await api().delete(`${s.base}/stories/${pushed}`).set(bearer(s.owner)).expect(204);
    await expireStories({ db: db(), storage: ctx.storage });
    expect(await pushes((await photoStory(s)).id)).toHaveLength(0);

    await db().story.updateMany({
      where: { merchantId: s.merchantId },
      data: { pushedAt: new Date(Date.now() - 4 * HOUR - 1000) },
    });
    expect(await pushes((await photoStory(s)).id)).toHaveLength(1);
  });
});

describe('watching', () => {
  it('counts each person once and marks the story seen', async () => {
    const [s, a, b] = [await fx.store(), await fx.customer(), await fx.customer()];
    await follow(s, a);
    const story = await photoStory(s);
    const view = (c: Customer) => api().post(`/v1/stories/${story.id}/view`).set(bearer(c.token));
    await Promise.all([view(a), view(a), view(b)]);
    await view(a).expect(204);
    const list = await api().get(`${s.base}/stories`).set(bearer(s.owner)).expect(200);
    // Only `a` follows the store, so one of the two viewers is a follower.
    expect((list.body as { items: Story[] }).items).toMatchObject([
      { id: story.id, viewCount: 2, followerViewCount: 1, notified: true },
    ]);
    expect((await feed(a)).items[0]?.seen).toBe(true);
    await api().post(`/v1/stories/${story.id}/view`).expect(401);
  });

  it('pages the feed, and drops removed, expired and suspended stores stories', async () => {
    const [s, t, c] = [await fx.store(), await fx.store(), await fx.customer()];
    await follow(s, c);
    await follow(t, c);
    const [one, two, three] = [await photoStory(s), await photoStory(t), await photoStory(s)];
    const first = await feed(c, '?limit=2');
    expect(first.items.map((i) => i.id)).toEqual([three.id, two.id]);
    const rest = await feed(c, `?limit=2&cursor=${first.nextCursor}`);
    expect(rest).toMatchObject({ items: [{ id: one.id }], nextCursor: null });

    const del = (id: string, x: Store) =>
      api().delete(`${x.base}/stories/${id}`).set(bearer(x.owner));
    await del(three.id, t).expect(404);
    await del(three.id, s).expect(204);
    await del(three.id, s).expect(404);
    expect(ctx.storage.objects.has(`public/${three.fileKey}`)).toBe(false);
    await db().merchant.update({ where: { id: t.merchantId }, data: { status: 'suspended' } });
    expect((await feed(c)).items.map((i) => i.id)).toEqual([one.id]);
    await db().story.update({ where: { id: one.id }, data: { expiresAt: new Date() } });
    expect((await feed(c)).items).toEqual([]);
    await api().post(`/v1/stories/${one.id}/view`).set(bearer(c.token)).expect(404);
  });
});
