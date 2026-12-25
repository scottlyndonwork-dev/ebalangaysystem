import { fill, waitlistStrings } from '@ebalangay/i18n/waitlist';
import { BUTUAN_BARANGAYS, waitlistMeSchema } from '@ebalangay/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { maskPhone } from '../src/modules/waitlist/service.js';
import { ageOtps, buildTestApp, randomIp, randomPhone } from './helpers.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
const site = { 'x-app-platform': 'waitlist' };
const barangay = BUTUAN_BARANGAYS[0]?.code ?? '';

let ctx: Ctx;
const api = () => request(ctx.app.server);

const sendCode = (phone: string, locale: 'en' | 'ceb' = 'en', ip = randomIp()) =>
  api().post('/v1/waitlist/code').set('x-forwarded-for', ip).send({ phone, locale });

/** Cookie header from a response's Set-Cookie lines. */
const cookiesOf = (res: request.Response) =>
  ([] as string[])
    .concat(res.headers['set-cookie'] ?? [])
    .map((c) => c.split(';')[0])
    .join('; ');

async function join(
  phone: string,
  role: 'customer' | 'merchant_owner' = 'customer',
  extra: Record<string, unknown> = {},
) {
  await ageOtps(ctx, phone, 61_000);
  await sendCode(phone).expect(200);
  const code = ctx.sms.lastCodeFor(phone);
  const res = await api()
    .post('/v1/waitlist/verify')
    .set('x-forwarded-for', randomIp())
    .send({ phone, code, mode: 'join', role, ...extra })
    .expect(200);
  return { res, cookie: cookiesOf(res) };
}

const details = (cookie: string, body: Record<string, unknown>) =>
  api().put('/v1/waitlist/me/details').set(site).set('cookie', cookie).send(body);

const userOf = (phone: string) =>
  ctx.app.db.user.findUniqueOrThrow({
    where: { phone },
    include: { waitlistSignups: true, waitlistProfile: true, consents: true },
  });

beforeAll(async () => {
  ctx = await buildTestApp({ env: { RATE_LIMIT_ENABLED: 'false' } });
});
afterAll(() => ctx.close());

describe('waitlist sign-up', () => {
  it('texts a code with no link, in the chosen language', async () => {
    const phone = randomPhone();
    const res = await sendCode(phone).expect(200);
    expect(res.body).toEqual({ expiresInSeconds: 300, resendAfterSeconds: 60 });
    const sms = ctx.sms.sent.at(-1)?.message ?? '';
    expect(sms).toMatch(
      /^eBalangay: Your code is \d{6}\. It expires in 5 minutes\. Never share this code with anyone\.$/,
    );
    expect(sms).not.toMatch(/https?:|www\.|\.ph\b|\.com\b/i);

    const other = randomPhone();
    await sendCode(other, 'ceb').expect(200);
    const code = ctx.sms.lastCodeFor(other) ?? '';
    expect(ctx.sms.sent.at(-1)?.message).toBe(fill(waitlistStrings('ceb').sms.code, { code }));
  });

  it('accepts the ways people type a number', async () => {
    const national = randomPhone().slice(3);
    await sendCode(`0${national}`).expect(200);
    await ageOtps(ctx, `+63${national}`, 61_000);
    await sendCode(national).expect(200);
    await api().post('/v1/waitlist/code').send({ phone: '12345' }).expect(400);
  });

  it('tells which limit was hit', async () => {
    const phone = randomPhone();
    await sendCode(phone).expect(200);
    const wait = await sendCode(phone).expect(429);
    expect(wait.body.error.details.reason).toBe('resend_wait');
    for (let i = 0; i < 2; i++) {
      await ageOtps(ctx, phone, 61_000);
      await sendCode(phone).expect(200);
    }
    await ageOtps(ctx, phone, 61_000);
    const many = await sendCode(phone).expect(429);
    expect(many.body.error.details.reason).toBe('too_many');
  });

  it('saves the account as soon as the code is right', async () => {
    const phone = randomPhone();
    const { res, cookie } = await join(phone);
    expect(res.body).toEqual({ registered: true, alreadyRegistered: false, next: 'details' });
    expect(cookie).toMatch(/eb_at=/);

    const user = await userOf(phone);
    expect(user.status).toBe('waitlisted');
    expect(user.createdVia).toBe('waitlist');
    expect(user.roles).toEqual(['customer']);
    expect(user.referralCode).toMatch(/^[A-Za-z0-9]{8}$/);
    expect(user.waitlistSignups).toHaveLength(1);
    expect(user.waitlistSignups[0]?.number).toBeGreaterThan(0);
    expect(user.consents.map((c) => [c.purpose, c.granted])).toEqual([['terms_privacy', true]]);
  });

  it('rejects wrong and expired codes', async () => {
    const phone = randomPhone();
    await sendCode(phone).expect(200);
    const wrong = await api()
      .post('/v1/waitlist/verify')
      .send({ phone, code: '000000', mode: 'join' });
    const code = ctx.sms.lastCodeFor(phone);
    if (code !== '000000') expect(wrong.body.error.code).toBe('OTP_INVALID');

    await ctx.app.db.otpRequest.updateMany({ where: { phone }, data: { expiresAt: new Date() } });
    const expired = await api().post('/v1/waitlist/verify').send({ phone, code, mode: 'join' });
    expect(expired.body.error.code).toBe('OTP_EXPIRED');
    expect(await ctx.app.db.user.findUnique({ where: { phone } })).toBeNull();
  });

  it('says "already on the list" only after the code, and keeps the number', async () => {
    const phone = randomPhone();
    await join(phone);
    const first = (await userOf(phone)).waitlistSignups[0]?.number;
    const again = await join(phone);
    expect(again.res.body).toMatchObject({ registered: true, alreadyRegistered: true });
    const user = await userOf(phone);
    expect(user.waitlistSignups.map((s) => s.number)).toEqual([first]);
  });

  it('gives each role its own increasing numbers', async () => {
    const a = randomPhone();
    const b = randomPhone();
    await join(a, 'merchant_owner');
    await join(b, 'merchant_owner');
    const na = (await userOf(a)).waitlistSignups[0]?.number ?? 0;
    const nb = (await userOf(b)).waitlistSignups[0]?.number ?? 0;
    expect(nb).toBeGreaterThan(na);
  });

  it('saves details, and returns people to them until they are done', async () => {
    const phone = randomPhone();
    const tag = phone.slice(-7);
    const { cookie } = await join(phone);
    await details(cookie, { firstName: 'Ana', barangayCode: '9999999999' }).expect(400);
    const saved = await details(cookie, {
      firstName: ' Ana ',
      barangayCode: barangay,
      email: `Ana.${tag}@Example.com`,
      news: true,
    }).expect(200);
    const me = waitlistMeSchema.parse(saved.body);
    expect(me).toMatchObject({
      firstName: 'Ana',
      email: `ana.${tag}@example.com`,
      barangayCode: barangay,
      news: true,
      detailsCompleted: true,
      next: 'me',
    });
    expect(me.phoneMasked).toBe(maskPhone(phone));
    expect(me.phoneMasked).not.toContain(phone.slice(-7));

    const login = await api()
      .post('/v1/waitlist/verify')
      .send({ phone, code: await freshCode(phone), mode: 'login' })
      .expect(200);
    expect(login.body).toEqual({ registered: true, alreadyRegistered: true, next: 'me' });
  });

  it('records news as separate, append-only choices', async () => {
    const phone = randomPhone();
    const { cookie } = await join(phone);
    const body = { firstName: 'Ben', outsideCity: 'Cabadbaran', news: false };
    await details(cookie, body).expect(200);
    await details(cookie, body).expect(200);
    await details(cookie, { ...body, news: true }).expect(200);
    const marketing = (await userOf(phone)).consents
      .filter((c) => c.purpose === 'marketing')
      .sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime())
      .map((c) => c.granted);
    expect(marketing).toEqual([false, true]);
    await expect(
      ctx.app.db.consent.updateMany({ where: { purpose: 'marketing' }, data: { granted: false } }),
    ).rejects.toThrow();
  });

  it('needs the business fields from a business', async () => {
    const phone = randomPhone();
    const { res, cookie } = await join(phone, 'merchant_owner');
    expect(res.body.next).toBe('details');
    await details(cookie, { firstName: 'Cora', barangayCode: barangay }).expect(400);
    const ok = await details(cookie, {
      firstName: 'Cora',
      barangayCode: barangay,
      businessName: 'Cora Store',
      businessType: 'sari_sari',
    }).expect(200);
    expect(ok.body).toMatchObject({ signupRole: 'merchant_owner', businessType: 'sari_sari' });
  });

  it('holds both roles on one number', async () => {
    const phone = randomPhone();
    const { cookie } = await join(phone);
    await details(cookie, {
      firstName: 'Dan',
      barangayCode: barangay,
      alsoBusiness: true,
      businessName: 'Dan Eatery',
      businessType: 'restaurant',
    }).expect(200);
    const user = await userOf(phone);
    expect(user.roles.sort()).toEqual(['customer', 'merchant_owner']);
    expect(user.waitlistSignups.map((s) => s.role).sort()).toEqual(['customer', 'merchant_owner']);
  });

  it('keeps where people came from and who invited them', async () => {
    const inviter = randomPhone();
    await join(inviter);
    const ref = (await userOf(inviter)).referralCode ?? '';
    const phone = randomPhone();
    await join(phone, 'customer', {
      attribution: { source: 'facebook', campaign: 'launch', ref },
    });
    const profile = (await userOf(phone)).waitlistProfile;
    expect(profile).toMatchObject({ source: 'facebook', campaign: 'launch' });
    expect(profile?.referredById).toBe((await userOf(inviter)).id);
  });

  it('login with a number that never joined makes nothing', async () => {
    const phone = randomPhone();
    const res = await api()
      .post('/v1/waitlist/verify')
      .send({ phone, code: await freshCode(phone), mode: 'login' })
      .expect(200);
    expect(res.body).toEqual({ registered: false });
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(await ctx.app.db.user.findUnique({ where: { phone } })).toBeNull();
  });
});

describe('waitlist sessions', () => {
  it('open only the waitlist routes', async () => {
    const { cookie } = await join(randomPhone());
    await api().get('/v1/waitlist/me').set('cookie', cookie).expect(200);
    const res = await api().get('/v1/me').set('cookie', cookie).expect(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('refresh while the account is still waitlisted', async () => {
    const { cookie } = await join(randomPhone());
    const res = await api().post('/v1/auth/refresh').set(site).set('cookie', cookie).expect(200);
    expect(cookiesOf(res)).toMatch(/eb_rt=/);
  });

  it('can ask for a login code right after joining (a used code sets no resend wait)', async () => {
    const phone = randomPhone();
    await join(phone);
    await sendCode(phone).expect(200);
    const code = ctx.sms.lastCodeFor(phone);
    const res = await api()
      .post('/v1/waitlist/verify')
      .set('x-forwarded-for', randomIp())
      .send({ phone, code, mode: 'login' })
      .expect(200);
    expect(res.body).toMatchObject({ registered: true, alreadyRegistered: true });
  });

  it('become full accounts at the first sign-in in a main app', async () => {
    const phone = randomPhone();
    await join(phone);
    await ageOtps(ctx, phone, 61_000);
    await api().post('/v1/auth/otp/request').send({ phone }).expect(200);
    await api()
      .post('/v1/auth/otp/verify')
      .send({ phone, code: ctx.sms.lastCodeFor(phone), platform: 'customer' })
      .expect(200);
    expect((await userOf(phone)).status).toBe('active');
  });
});

describe('waitlist bot check', () => {
  it('sends no code without a passing Turnstile token', async () => {
    const guarded = await buildTestApp({
      env: { RATE_LIMIT_ENABLED: 'false', TURNSTILE_SECRET_KEY: 'test-secret' },
    });
    try {
      const phone = randomPhone();
      const res = await request(guarded.app.server)
        .post('/v1/waitlist/code')
        .send({ phone })
        .expect(403);
      expect(res.body.error.details.reason).toBe('bot_check');
      expect(guarded.sms.sent).toHaveLength(0);
    } finally {
      await guarded.close();
    }
  });
});

async function freshCode(phone: string): Promise<string> {
  await ageOtps(ctx, phone, 61_000);
  await sendCode(phone).expect(200);
  return ctx.sms.lastCodeFor(phone) ?? '';
}
