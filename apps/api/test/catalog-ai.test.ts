import { randomUUID } from 'node:crypto';
import { ALL_MERCHANT_PERMISSIONS, MAX_DESCRIPTIONS_PER_DAY } from '@ebalangay/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AiRequest, AiResult } from '../src/lib/ai.js';
import { buildTestApp, randomPhone } from './helpers.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
let ctx: Ctx;
let off: Ctx;
const asked: AiRequest[] = [];
let answer: Pick<AiResult, 'text' | 'outcome'>;

async function store(app: Ctx['app']) {
  const person = () => app.db.user.create({ data: { phone: randomPhone() } });
  const [owner, cashier] = [await person(), await person()];
  const m = await app.db.merchant.create({
    data: {
      slug: `ai-${randomUUID().slice(0, 8)}`,
      name: 'Secret Store Name',
      businessType: 'restaurant',
      status: 'active',
      phone: '+639171234567',
      addressLine: 'J.C. Aquino Ave',
      barangay: 'Libertad',
      city: 'Butuan City',
      province: 'Agusan del Norte',
      lat: 8.9475,
      lng: 125.5406,
    },
  });
  await app.db.merchantStaff.createMany({
    data: [
      {
        merchantId: m.id,
        userId: owner.id,
        displayName: 'Owner',
        rolePreset: 'owner',
        permissions: [...ALL_MERCHANT_PERMISSIONS],
      },
      {
        merchantId: m.id,
        userId: cashier.id,
        displayName: 'Cashier',
        rolePreset: 'cashier',
        permissions: ['orders.manage'],
      },
    ],
  });
  const auth = (sub: string) => ({
    authorization: `Bearer ${app.jwt.sign({ typ: 'access', sub, roles: ['customer'], app: 'merchant', sid: randomUUID() })}`,
  });
  return {
    id: m.id,
    base: `/v1/merchants/${m.id}`,
    ownerId: owner.id,
    owner: auth(owner.id),
    cashier: auth(cashier.id),
  };
}

beforeAll(async () => {
  const env = { RATE_LIMIT_ENABLED: 'false' };
  ctx = await buildTestApp({
    env,
    ai: {
      write: async (req) => {
        asked.push(req);
        return {
          ...answer,
          model: 'test-model',
          inputTokens: 100,
          outputTokens: 20,
          costMicrosUsd: 800,
          durationMs: 5,
        };
      },
    },
  });
  off = await buildTestApp({ env });
});
afterAll(async () => {
  await Promise.all([ctx.close(), off.close()]);
});

describe('AI product descriptions', () => {
  it('writes one from the name, notes and photo, and logs what it cost', async () => {
    const s = await store(ctx.app);
    const http = request(ctx.app.server);
    const p = await ctx.app.db.product.create({
      data: {
        merchantId: s.id,
        name: 'Adobo',
        basePriceCentavos: 12000n,
        images: { create: { url: 'https://cdn.test/a', fileKey: 'ai/photo', sortOrder: 0 } },
      },
    });
    await ctx.storage.put('public', 'ai/photo/display.webp', Buffer.from('pic'), 'image/webp');
    answer = { text: 'Lami nga adobo.', outcome: 'ok' };
    const res = await http
      .post(`${s.base}/products/describe`)
      .set(s.owner)
      .send({ name: 'Adobo', notes: 'with egg', locale: 'ceb', productId: p.id })
      .expect(200);
    expect(res.body).toEqual({ description: 'Lami nga adobo.' });

    const sent = asked.at(-1);
    expect(sent?.system).toContain('Cebuano');
    expect(sent?.text).toContain('with egg');
    expect(sent?.image?.toString()).toBe('pic');
    expect(JSON.stringify(sent)).not.toContain('Secret Store Name');
    const calls = await ctx.app.db.aiCall.findMany({ where: { merchantId: s.id } });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      feature: 'product_description',
      userId: s.ownerId,
      outcome: 'ok',
      inputTokens: 100,
      costMicrosUsd: 800n,
    });
  });

  it('answers 503 when nothing could be written, and still logs it', async () => {
    const s = await store(ctx.app);
    answer = { text: null, outcome: 'refused' };
    await request(ctx.app.server)
      .post(`${s.base}/products/describe`)
      .set(s.owner)
      .send({ name: 'X', locale: 'en' })
      .expect(503);
    const [call] = await ctx.app.db.aiCall.findMany({ where: { merchantId: s.id } });
    expect(call?.outcome).toBe('refused');
  });

  it('stops at the daily limit, needs catalog.edit and the store’s own product', async () => {
    const s = await store(ctx.app);
    const other = await store(ctx.app);
    const http = request(ctx.app.server);
    answer = { text: 'Ok.', outcome: 'ok' };
    const ask = (who: { authorization: string }, body = {}) =>
      http
        .post(`${s.base}/products/describe`)
        .set(who)
        .send({ name: 'X', locale: 'en', ...body });
    await ask(s.cashier).expect(403);
    await ask(other.owner).expect(403);
    const theirs = await ctx.app.db.product.create({
      data: { merchantId: other.id, name: 'Theirs', basePriceCentavos: 1n },
    });
    await ask(s.owner, { productId: theirs.id }).expect(404);

    const before = asked.length;
    await ctx.app.db.aiCall.createMany({
      data: Array.from({ length: MAX_DESCRIPTIONS_PER_DAY }, () => ({
        feature: 'product_description',
        merchantId: s.id,
        model: 'm',
        outcome: 'ok',
        durationMs: 1,
      })),
    });
    const res = await ask(s.owner).expect(429);
    expect(res.body.error.details).toEqual({ dailyLimit: MAX_DESCRIPTIONS_PER_DAY });
    expect(asked).toHaveLength(before);
  });

  it('is switched off without a key', async () => {
    const s = await store(off.app);
    const http = request(off.app.server);
    const flag = await http.get(`${s.base}/ai`).set(s.owner).expect(200);
    expect(flag.body).toEqual({ productDescription: false });
    await http
      .post(`${s.base}/products/describe`)
      .set(s.owner)
      .send({ name: 'X', locale: 'en' })
      .expect(503);
    const on = await store(ctx.app);
    const yes = await request(ctx.app.server).get(`${on.base}/ai`).set(on.owner).expect(200);
    expect(yes.body).toEqual({ productDescription: true });
  });
});
