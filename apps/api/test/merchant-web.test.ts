import { randomUUID } from 'node:crypto';
import { hmac } from '../src/lib/crypto.js';
import type { AppPlatform, MerchantProfile, UserRole } from '@ebalangay/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateTotp } from '../src/lib/totp.js';
import { ageOtps, buildTestApp, codeFor, randomIp, randomPhone } from './helpers.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
let ctx: Ctx;
const PROXY_SECRET = 'test-web-proxy-secret-0123456789abcdef';
const PASSWORD = 'Sapat-na-Haba-2026!';

beforeAll(async () => {
  ctx = await buildTestApp({
    env: { RATE_LIMIT_ENABLED: 'false', WEB_PROXY_SECRET: PROXY_SECRET },
  });
});
afterAll(() => ctx.close());

const api = () => request(ctx.app.server);
const cookieHeader = (res: request.Response) =>
  ((res.headers['set-cookie'] as unknown as string[] | undefined) ?? [])
    .map((c) => c.split(';')[0])
    .join('; ');
const web = { 'x-app-platform': 'merchant-web' };

async function textCode(phone: string) {
  await ageOtps(ctx, phone, 61_000);
  await api()
    .post('/v1/auth/otp/request')
    .set('x-forwarded-for', randomIp())
    .send({ phone })
    .expect(200);
  return codeFor(ctx, phone);
}
async function otpLogin(phone: string) {
  const code = await textCode(phone);
  return api()
    .post('/v1/auth/otp/login')
    .set('x-forwarded-for', randomIp())
    .send({ phone, code })
    .expect(200);
}

const tokenFor = (userId: string, roles: UserRole[], app: AppPlatform = 'merchant-web') =>
  ctx.app.jwt.sign({ typ: 'access', sub: userId, roles, app, sid: randomUUID() });
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const newUser = () =>
  ctx.app.db.user.create({
    data: { phone: randomPhone(), roles: ['customer'], firstName: 'Nena' },
  });

const application = {
  name: 'Botika ni Nena',
  businessType: 'pharmacy',
  phone: '+639171234567',
  addressLine: 'J.C. Aquino Ave',
  barangay: 'Libertad',
  city: 'Butuan City',
  location: { lat: 8.9475, lng: 125.5406 },
};
async function newStore(over: object = {}) {
  const owner = await newUser();
  const token = tokenFor(owner.id, ['customer']);
  const res = await api()
    .post('/v1/merchants')
    .set(bearer(token))
    .send({ ...application, ...over })
    .expect(201);
  return { owner, token, id: (res.body as MerchantProfile).id };
}

describe('web sign-in with an SMS code', () => {
  it('signs up a new owner into cookies and lets them start a store', async () => {
    const res = await otpLogin(randomPhone());
    expect(res.body.status).toBe('authenticated');
    expect(JSON.stringify(res.body)).not.toMatch(/"accessToken"|"refreshToken"/);
    const cookie = cookieHeader(res);
    expect(cookie).toContain('eb_at=');
    const me = await api()
      .patch('/v1/me')
      .set('cookie', cookie)
      .set(web)
      .send({ firstName: 'Nena', locale: 'ceb' })
      .expect(200);
    expect(me.body).toMatchObject({ firstName: 'Nena', locale: 'ceb' });
    await api().post('/v1/merchants').set('cookie', cookie).set(web).send(application).expect(201);
  });

  it('asks for the authenticator code when two-factor is on', async () => {
    const { owner } = await newStore();
    const phone = owner.phone ?? '';
    const token = tokenFor(owner.id, ['merchant_owner']);
    const setup = await api().post('/v1/auth/totp/setup').set(bearer(token)).send({}).expect(200);
    const secret = setup.body.secret as string;
    await api()
      .post('/v1/auth/totp/enable')
      .set(bearer(token))
      .send({ code: generateTotp(secret, Date.now()) })
      .expect(204);
    const res = await otpLogin(phone);
    expect(res.body.status).toBe('totp_required');
    expect(res.headers['set-cookie']).toBeUndefined();
    await api()
      .post('/v1/auth/login/totp')
      .send({
        mfaToken: res.body.mfaToken,
        code: generateTotp(secret, Date.now() + 30_000),
      })
      .expect(200);
  });

  it('two tabs refreshing together both stay signed in; a late replay ends the session', async () => {
    const cookie = cookieHeader(await otpLogin(randomPhone()));
    const refresh = (c = cookie) =>
      api().post('/v1/auth/refresh').set('cookie', c).set(web).send({});
    const both = await Promise.all([refresh(), refresh()]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);

    await ctx.app.db.refreshToken.updateMany({
      where: { rotatedAt: { not: null }, app: 'merchant_web' },
      data: { rotatedAt: new Date(Date.now() - 60_000) },
    });
    await refresh().expect(401);
    await refresh(cookieHeader(both[0] as request.Response)).expect(401);
  });
});

describe('password', () => {
  it('sets the first one freely, then needs the old one or a code, and ends other sessions', async () => {
    const { owner } = await newStore();
    const phone = owner.phone ?? '';
    const other = cookieHeader(await otpLogin(phone));
    const mine = cookieHeader(await otpLogin(phone));
    const put = (body: object) =>
      api().put('/v1/me/password').set('cookie', mine).set(web).send(body);

    await put({ newPassword: 'short' }).expect(400);
    await put({ newPassword: PASSWORD }).expect(204);
    const sec = await api().get('/v1/me/security').set('cookie', mine).expect(200);
    expect(sec.body).toEqual({ hasPassword: true, totpEnabled: false });
    await api().post('/v1/auth/refresh').set('cookie', other).set(web).send({}).expect(401);
    await api().post('/v1/auth/refresh').set('cookie', mine).set(web).send({}).expect(200);

    const next = `${PASSWORD}-2`;
    await put({ newPassword: next }).expect(403);
    await put({ newPassword: next, currentPassword: 'wrong' }).expect(403);
    await put({ newPassword: next, currentPassword: PASSWORD }).expect(204);
    await put({ newPassword: PASSWORD, otpCode: await textCode(phone) }).expect(204);
    await api()
      .post('/v1/auth/login')
      .send({ identifier: phone, password: PASSWORD, platform: 'merchant-web' })
      .expect(200);
  });
});

describe('visitor IP from the web server', () => {
  const ipOf = async (headers: Record<string, string>) => {
    const phone = randomPhone();
    await api().post('/v1/auth/otp/request').set(headers).send({ phone }).expect(200);
    const row = await ctx.app.db.otpRequest.findFirstOrThrow({ where: { phone } });
    return row.ipHash;
  };
  const hashed = (ip: string) => hmac(ctx.app.env.OTP_PEPPER, `ip:${ip}`);
  it('is trusted only with the shared secret', async () => {
    const [server, visitor, other] = [randomIp(), randomIp(), randomIp()];
    const base = { 'x-forwarded-for': server, 'x-eb-client-ip': visitor };
    expect(await ipOf({ ...base, 'x-eb-proxy-secret': PROXY_SECRET })).toBe(hashed(visitor));
    expect(await ipOf({ ...base, 'x-eb-proxy-secret': 'wrong' })).toBe(hashed(server));
    expect(await ipOf({ 'x-forwarded-for': other, 'x-eb-client-ip': visitor })).toBe(hashed(other));
  });
});

describe('onboarding extras', () => {
  it('a pharmacy needs BIR and its FDA licence; the type can change until approval', async () => {
    const { id, token } = await newStore();
    const submit = () => api().post(`/v1/merchants/${id}/application/submit`).set(bearer(token));
    expect((await submit().expect(400)).body.error.details.missing).toEqual([
      ['valid_id'],
      ['mayors_permit'],
      ['dti', 'sec'],
      ['bir'],
      ['fda_ltp'],
    ]);
    const patch = (businessType: string) =>
      api().patch(`/v1/merchants/${id}`).set(bearer(token)).send({ businessType });
    await patch('retail').expect(200);
    expect((await submit().expect(400)).body.error.details.missing).not.toContainEqual(['fda_ltp']);
    await ctx.app.db.merchant.update({ where: { id }, data: { status: 'active' } });
    await patch('retail').expect(200);
    await patch('pharmacy').expect(409);
  });

  it('can start without a map pin but not submit without one', async () => {
    const { id, token } = await newStore({ businessType: 'retail', location: undefined });
    await ctx.app.db.merchantDocument.createMany({
      data: ['valid_id', 'mayors_permit', 'dti', 'bir'].map((type) => ({
        merchantId: id,
        type,
        fileKey: `${id}/${type}`,
      })),
    });
    const submit = () => api().post(`/v1/merchants/${id}/application/submit`).set(bearer(token));
    expect((await submit().expect(400)).body.error.details).toEqual({ locationMissing: true });
    await api()
      .patch(`/v1/merchants/${id}`)
      .set(bearer(token))
      .send({ location: application.location })
      .expect(200);
    expect((await submit().expect(200)).body.status).toBe('pending_review');
  });

  it('keeps one live plan, chosen by the owner', async () => {
    const { id, token } = await newStore();
    const plan = () => api().get(`/v1/merchants/${id}/plan`).set(bearer(token)).expect(200);
    expect((await plan()).body).toEqual({
      plans: [{ code: 'free', priceCentavos: 0 }],
      current: null,
    });
    const choose = () =>
      api().put(`/v1/merchants/${id}/plan`).set(bearer(token)).send({ plan: 'free' });
    await Promise.all([choose().expect(200), choose().expect(200)]);
    expect((await plan()).body.current).toMatchObject({ code: 'free', status: 'active' });
    expect(await ctx.app.db.subscription.count({ where: { merchantId: id } })).toBe(1);
  });

  it('sets store tags from the known list', async () => {
    const slug = `t-${randomUUID().slice(0, 8)}`;
    await ctx.app.db.storeTag.create({ data: { slug, name: 'Milk tea' } });
    const { id, token } = await newStore();
    const put = (slugs: string[]) =>
      api().put(`/v1/merchants/${id}/tags`).set(bearer(token)).send({ slugs });
    expect((await put([slug]).expect(200)).body.tags).toEqual([{ slug, name: 'Milk tea' }]);
    await put(['no-such-tag']).expect(400);
    const list = await api().get('/v1/stores/tags').expect(200);
    expect(list.body.items).toContainEqual({ slug, name: 'Milk tea' });
  });

  it('lists key products on their own and tells the cancellation protection rate', async () => {
    const { id, token } = await newStore();
    for (const [name, isKey] of [
      ['Lechon', true],
      ['Rice', false],
    ] as const) {
      await api()
        .post(`/v1/merchants/${id}/products`)
        .set(bearer(token))
        .send({ name, isKey, basePriceCentavos: 10_000 })
        .expect(201);
    }
    const names = async (query: string) => {
      const res = await api().get(`/v1/merchants/${id}/products${query}`).set(bearer(token));
      return (res.body.items as { name: string }[]).map((p) => p.name).sort();
    };
    expect(await names('?key=true')).toEqual(['Lechon']);
    expect(await names('?key=false')).toEqual(['Rice']);
    expect(await names('')).toEqual(['Lechon', 'Rice']);

    const url = `/v1/merchants/${id}/protection`;
    const res = await api().get(url).set(bearer(token)).expect(200);
    expect(res.body.rateBps).toBeGreaterThan(0);
    const outsider = await newUser();
    await api()
      .get(url)
      .set(bearer(tokenFor(outsider.id, ['customer'])))
      .expect(403);
  });

  it('shows badge progress without counting an empty store as complete', async () => {
    const { id, token } = await newStore();
    const res = await api().get(`/v1/merchants/${id}/badge`).set(bearer(token)).expect(200);
    const rules = res.body.rules as { rule: string; value: number | null; met: boolean }[];
    expect(rules.every((r) => !r.met)).toBe(true);
    expect(rules.find((r) => r.rule === 'rating')).toMatchObject({ value: null, target: 450 });
  });
});

describe('staff access', () => {
  it('a cashier cannot open Finance or Staff; the owner sees who did what', async () => {
    const { id, token, owner } = await newStore();
    const cashier = await newUser();
    const url = `/v1/merchants/${id}`;
    const invited = await api()
      .post(`${url}/staff`)
      .set(bearer(token))
      .send({ phone: cashier.phone, displayName: 'Jun', rolePreset: 'cashier' })
      .expect(201);
    const ct = bearer(tokenFor(cashier.id, ['merchant_staff']));

    const access = await api().get(`${url}/access`).set(ct).expect(200);
    expect(access.body).toMatchObject({
      isOwner: false,
      permissions: ['orders.manage', 'pos.use'],
    });
    for (const path of ['balance', 'transactions', 'payout-accounts', 'settlements']) {
      await api().get(`${url}/${path}`).set(ct).expect(403);
    }
    await api().get(`${url}/staff`).set(ct).expect(403);
    await api().get(`${url}/activity`).set(ct).expect(403);
    await api().get(`${url}/plan`).set(ct).expect(403);

    await api().post(`${url}/pause`).set(ct).send({ minutes: 30 }).expect(200);
    const log = await api().get(`${url}/activity`).set(bearer(token)).expect(200);
    const items = log.body.items as Record<string, unknown>[];
    expect(items[0]).toMatchObject({
      action: 'merchant.pause',
      actorName: 'Jun',
      byPlatform: false,
    });
    expect(items[1]).toMatchObject({
      action: 'merchant.staff.invite',
      actorName: 'Nena',
      targetName: 'Jun',
    });
    expect(JSON.stringify(items)).not.toMatch(/userAgent|"ip"/);

    const one = await api()
      .get(`${url}/activity?staffId=${invited.body.id}`)
      .set(bearer(token))
      .expect(200);
    expect(one.body.items).toHaveLength(1);

    const page = await api().get(`${url}/activity?limit=1`).set(bearer(token)).expect(200);
    expect(page.body.nextCursor).toBeTruthy();

    const toggle = async (isActive: boolean) => {
      await api()
        .patch(`${url}/staff/${invited.body.id}`)
        .set(bearer(token))
        .send({ isActive })
        .expect(200);
      const res = await api().get(`${url}/activity?limit=1`).set(bearer(token)).expect(200);
      return res.body.items[0];
    };
    expect(await toggle(false)).toMatchObject({
      action: 'merchant.staff.deactivate',
      targetName: 'Jun',
    });
    expect(await toggle(true)).toMatchObject({ action: 'merchant.staff.reactivate' });

    // Another store's owner sees nothing of it.
    const stranger = await newStore();
    await api().get(`${url}/activity`).set(bearer(stranger.token)).expect(403);
    expect(owner.id).not.toBe(cashier.id);
  });
});
