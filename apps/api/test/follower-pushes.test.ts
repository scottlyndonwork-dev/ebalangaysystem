import {
  addManilaDays,
  type FollowerPush,
  type FollowerPushQuota,
  startOfManilaDay,
} from '@ebalangay/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FOLLOWER_PUSH_CHUNK } from '../src/modules/follower-pushes/notify.js';
import { bearer, fixtures } from './fixtures.js';
import { buildTestApp, randomPhone } from './helpers.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
let ctx: Ctx;
const fx = fixtures(() => ctx);
const api = () => request(ctx.app.server);
const db = () => ctx.app.db;
type Store = Awaited<ReturnType<typeof fx.store>>;
type Customer = Awaited<ReturnType<typeof fx.customer>>;

beforeAll(async () => {
  ctx = await buildTestApp();
  await fx.zone();
});
afterAll(async () => ctx.close());

const message = { title: 'Bag-ong luto', body: 'Lechon manok, 20% off karon!' };
const send = (s: Store, body: object = message, token = s.owner) =>
  api().post(`${s.base}/follower-pushes`).set(bearer(token)).send(body);
const quota = async (s: Store) =>
  (await api().get(`${s.base}/follower-pushes/quota`).set(bearer(s.owner)).expect(200))
    .body as FollowerPushQuota;
const follow = (s: Store, c: Customer) =>
  api().put(`/v1/stores/${s.merchantId}/follow`).set(bearer(c.token)).expect(200);
const outbox = (id: string) =>
  db().outboxEvent.findMany({ where: { aggregateType: 'follower_push', aggregateId: id } });

describe('messages to followers', () => {
  it('pushes the message to followers, not blocked customers, once a day', async () => {
    const [s, a, b, blocked] = [
      await fx.store(),
      await fx.customer(),
      await fx.customer(),
      await fx.customer(),
    ];
    await Promise.all([follow(s, a), follow(s, b), follow(s, blocked)]);
    await db().merchantCustomerBlock.create({
      data: { merchantId: s.merchantId, userId: blocked.userId },
    });
    expect(await quota(s)).toEqual({ followerCount: 2, perDay: 1, sentToday: 0, nextAt: null });

    const sent = (await send(s).expect(201)).body as FollowerPush;
    expect(sent).toMatchObject({ ...message, recipientCount: 2 });
    const [event] = await outbox(sent.id);
    expect(event?.push).toMatchObject({
      titleKey: 'notifications:followerMessage.title',
      category: 'promo',
      app: 'customer',
      params: { store: s.merchant.name, ...message },
    });
    expect([...((event?.push as { userIds: string[] }).userIds ?? [])].sort()).toEqual(
      [a.userId, b.userId].sort(),
    );

    const after = await quota(s);
    expect(after).toMatchObject({ sentToday: 1 });
    expect(after.nextAt).toBe(addManilaDays(startOfManilaDay(new Date()), 1).toISOString());
    const again = await send(s).expect(429);
    expect(again.body.error.details).toMatchObject({ nextAt: after.nextAt });

    // Yesterday's message no longer counts.
    await db().followerPush.updateMany({
      where: { merchantId: s.merchantId },
      data: { createdAt: new Date(Date.now() - 25 * 3_600_000) },
    });
    await send(s).expect(201);

    const list = await api().get(`${s.base}/follower-pushes?limit=1`).set(bearer(s.owner));
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.nextCursor).toBeTruthy();
    const rest = await api()
      .get(`${s.base}/follower-pushes?limit=1&cursor=${list.body.nextCursor}`)
      .set(bearer(s.owner));
    expect(rest.body).toMatchObject({ items: [{ id: sent.id }], nextCursor: null });
  });

  it('uses the platform setting for messages per day', async () => {
    const [s, c] = [await fx.store(), await fx.customer()];
    await follow(s, c);
    await db().platformSetting.upsert({
      where: { key: 'follower_push_per_day' },
      create: { key: 'follower_push_per_day', value: 2 },
      update: { value: 2 },
    });
    try {
      await send(s).expect(201);
      await send(s).expect(201);
      await send(s).expect(429);
    } finally {
      await db().platformSetting.delete({ where: { key: 'follower_push_per_day' } });
    }
  });

  it('sends two at once only once', async () => {
    const [s, c] = [await fx.store(), await fx.customer()];
    await follow(s, c);
    const codes = (await Promise.all([send(s), send(s)])).map((r) => r.status).sort();
    expect(codes).toEqual([201, 429]);
  });

  it('splits large follower lists into several pushes', async () => {
    const s = await fx.store();
    const phones = new Set<string>();
    while (phones.size <= FOLLOWER_PUSH_CHUNK) phones.add(randomPhone());
    const users = await db().user.createManyAndReturn({
      data: [...phones].map((phone) => ({ phone, roles: ['customer'] })),
      select: { id: true },
    });
    await db().follower.createMany({
      data: users.map((u) => ({ userId: u.id, merchantId: s.merchantId })),
    });
    const sent = (await send(s).expect(201)).body as FollowerPush;
    expect(sent.recipientCount).toBe(FOLLOWER_PUSH_CHUNK + 1);
    expect(await outbox(sent.id)).toHaveLength(2);
  });

  it('refuses bad input, staff without permission, other stores, closed stores, no followers', async () => {
    const [s, other, c] = [await fx.store(), await fx.store(), await fx.customer()];
    await send(s).expect(409);
    await follow(s, c);
    await send(s, { title: '', body: 'x' }).expect(400);
    await send(s, { title: 'x'.repeat(61), body: 'x' }).expect(400);
    await send(s, { title: 'x', body: 'x'.repeat(201) }).expect(400);
    await send(s, message, s.kitchen).expect(403);
    await send(s, message, other.owner).expect(403);
    await api().get(`${s.base}/follower-pushes`).set(bearer(c.token)).expect(403);
    await db().merchant.update({ where: { id: s.merchantId }, data: { status: 'suspended' } });
    expect((await send(s)).status).toBeGreaterThanOrEqual(400);
    expect(await db().followerPush.count({ where: { merchantId: s.merchantId } })).toBe(0);
  });
});
