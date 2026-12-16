import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildTestApp, randomIp, randomPhone, signInWithOtp } from './helpers.js';

describe('request limits', () => {
  let ctx: Awaited<ReturnType<typeof buildTestApp>>;
  let first: string;
  let second: string;

  beforeAll(async () => {
    ctx = await buildTestApp();
    first = (await signInWithOtp(ctx, randomPhone())).tokens.accessToken;
    second = (await signInWithOtp(ctx, randomPhone())).tokens.accessToken;
  });
  afterAll(() => ctx.close());

  const left = async (ip: string, headers: Record<string, string> = {}) => {
    const res = await request(ctx.app.server)
      .get('/v1/me')
      .set({ 'x-forwarded-for': ip, ...headers });
    return Number(res.headers['x-ratelimit-remaining']);
  };
  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

  it('counts people on one address separately, and one person across addresses together', async () => {
    const shop = randomIp();
    expect(await left(shop, bearer(first))).toBe(299);
    expect(await left(shop, bearer(second))).toBe(299);
    expect(await left(shop)).toBe(299);
    expect(await left(randomIp(), bearer(first))).toBe(298);
    expect(await left(randomIp(), { cookie: `eb_at=${first}` })).toBe(297);
  });

  it('counts forged tokens by address', async () => {
    const ip = randomIp();
    const [head, , signature] = first.split('.');
    const forged = (sub: string) =>
      bearer(
        `${head}.${Buffer.from(JSON.stringify({ typ: 'access', sub })).toString('base64url')}.${signature}`,
      );
    expect(await left(ip, forged('a'))).toBe(299);
    expect(await left(ip, forged('b'))).toBe(298);
    expect(await left(ip, bearer('junk'))).toBe(297);
  });

  it('keeps password tries per address, signed in or not', async () => {
    const ip = randomIp();
    const tryOnce = (token: string) =>
      request(ctx.app.server)
        .put('/v1/me/password')
        .set({ 'x-forwarded-for': ip, ...bearer(token) })
        .send({});
    for (let i = 0; i < 5; i += 1) expect((await tryOnce(first)).status).not.toBe(429);
    const refused = await tryOnce(second);
    expect(refused.status).toBe(429);
    expect(refused.body.error.code).toBe('RATE_LIMITED');
  });
});
