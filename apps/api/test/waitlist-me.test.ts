import { BUTUAN_BARANGAYS, waitlistMeSchema, type WaitlistMe } from '@ebalangay/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deleteAccount } from '../src/modules/users/deletion.js';
import { fixtures } from './fixtures.js';
import { ageOtps, buildTestApp, randomIp, randomPhone } from './helpers.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
type Role = 'customer' | 'merchant_owner';
const site = { 'x-app-platform': 'waitlist' };
// A barangay other waitlist tests don't use, so counts move only with this file.
const barangay = BUTUAN_BARANGAYS[40]?.code ?? '';

let ctx: Ctx;
const fx = fixtures(() => ctx);
const api = () => request(ctx.app.server);

const cookiesOf = (res: request.Response) =>
  ([] as string[])
    .concat(res.headers['set-cookie'] ?? [])
    .map((c) => c.split(';')[0])
    .join('; ');

async function signIn(
  phone: string,
  mode: 'join' | 'login',
  role: Role = 'customer',
  ref?: string,
) {
  await ageOtps(ctx, phone, 61_000);
  await api()
    .post('/v1/waitlist/code')
    .set('x-forwarded-for', randomIp())
    .send({ phone })
    .expect(200);
  const res = await api()
    .post('/v1/waitlist/verify')
    .set('x-forwarded-for', randomIp())
    .send({
      phone,
      code: ctx.sms.lastCodeFor(phone),
      mode,
      role,
      ...(ref ? { attribution: { ref } } : {}),
    })
    .expect(200);
  return { body: res.body as { registered: boolean; next?: string }, cookie: cookiesOf(res) };
}

async function member(role: Role = 'customer', opts: { news?: boolean; ref?: string } = {}) {
  const phone = randomPhone();
  const { cookie } = await signIn(phone, 'join', role, opts.ref);
  const res = await api()
    .put('/v1/waitlist/me/details')
    .set(site)
    .set('cookie', cookie)
    .send({
      firstName: 'Ana',
      barangayCode: barangay,
      news: opts.news ?? false,
      ...(role === 'merchant_owner'
        ? { businessName: 'Ana Store', businessType: 'sari_sari' }
        : {}),
    })
    .expect(200);
  return { phone, cookie, me: waitlistMeSchema.parse(res.body) };
}

const getMe = async (cookie: string): Promise<WaitlistMe> =>
  waitlistMeSchema.parse(
    (await api().get('/v1/waitlist/me').set(site).set('cookie', cookie).expect(200)).body,
  );

const consentsOf = (phone: string, purpose: string) =>
  ctx.app.db.consent.findMany({
    where: { purpose, user: { phone } },
    orderBy: { createdAt: 'asc' },
    select: { granted: true },
  });

beforeAll(async () => {
  ctx = await buildTestApp({ env: { RATE_LIMIT_ENABLED: 'false' } });
});
afterAll(() => ctx.close());

describe('waitlist account page', () => {
  it('gives a random share code, real barangay counts and the questionnaire state', async () => {
    const a = await member('customer');
    expect(a.me.shareCode).toMatch(/^[A-Za-z0-9]{4,16}$/);
    expect(a.me.shareCode).not.toContain(a.phone.slice(-4));
    expect(a.me.surveys).toEqual([{ role: 'customer', state: 'none' }]);
    const before = a.me.barangayCount;
    expect(before).not.toBeNull();

    await member('customer');
    const biz = await member('merchant_owner');
    const after = (await getMe(a.cookie)).barangayCount;
    expect(after).toEqual({
      people: (before?.people ?? 0) + 2,
      customers: (before?.customers ?? 0) + 1,
    });
    expect(biz.me.surveys).toEqual([{ role: 'merchant_owner', state: 'none' }]);

    // Joined but details not done yet: not counted.
    await signIn(randomPhone(), 'join');
    expect((await getMe(a.cookie)).barangayCount).toEqual(after);

    await api().post('/v1/waitlist/survey/customer/start').set(site).set('cookie', a.cookie);
    expect((await getMe(a.cookie)).surveys).toEqual([{ role: 'customer', state: 'started' }]);
  });

  it('sends a customer who later joins as a business back to the details for the business fields', async () => {
    const { phone } = await member('customer');
    const { body, cookie } = await signIn(phone, 'join', 'merchant_owner');
    expect(body.next).toBe('details');
    // Also after a reload: the account itself says the details are not done.
    expect((await getMe(cookie)).next).toBe('details');
    await api()
      .put('/v1/waitlist/me/details')
      .set(site)
      .set('cookie', cookie)
      .send({
        firstName: 'Ana',
        barangayCode: barangay,
        businessName: 'Ana Store',
        businessType: 'sari_sari',
      })
      .expect(200);
    expect((await getMe(cookie)).next).toBe('me');
  });

  it('has no count for people outside Butuan', async () => {
    const phone = randomPhone();
    const { cookie } = await signIn(phone, 'join');
    const res = await api()
      .put('/v1/waitlist/me/details')
      .set(site)
      .set('cookie', cookie)
      .send({ firstName: 'Ben', barangayCode: null, outsideCity: 'Cabadbaran' })
      .expect(200);
    expect(waitlistMeSchema.parse(res.body).barangayCount).toBeNull();
  });

  it('turns news on and off, appending a consent only when the choice changes', async () => {
    const { phone, cookie } = await member('customer', { news: false });
    const set = (news: unknown) =>
      api().put('/v1/waitlist/me/news').set(site).set('cookie', cookie).send({ news });

    expect(waitlistMeSchema.parse((await set(true).expect(200)).body).news).toBe(true);
    await set(true).expect(200);
    expect(waitlistMeSchema.parse((await set(false).expect(200)).body).news).toBe(false);
    expect(await consentsOf(phone, 'marketing')).toEqual([
      { granted: false },
      { granted: true },
      { granted: false },
    ]);
    await set('yes').expect(400);
    await api().put('/v1/waitlist/me/news').set(site).send({ news: true }).expect(401);
  });

  it('deletes the account: details, answers and sign-ins, with the number never reused', async () => {
    const referrer = await member('customer', { news: true });
    const { phone, cookie, me } = await member('customer', {
      news: true,
      ref: referrer.me.shareCode ?? undefined,
    });
    const invited = await member('customer', { ref: me.shareCode ?? undefined });
    const user = await ctx.app.db.user.findUniqueOrThrow({ where: { phone } });
    const number = me.signups[0]?.number ?? 0;

    const start = await api()
      .post('/v1/waitlist/survey/customer/start')
      .set(site)
      .set('cookie', cookie)
      .expect(200);
    expect(start.body.started).toBe(true);
    const link = await ctx.app.db.surveyResponseLink.findFirstOrThrow({
      where: { userId: user.id },
    });
    await api()
      .post('/v1/waitlist/survey/customer/finish')
      .set(site)
      .set('cookie', cookie)
      .send({ fixFirst: '', contact: true })
      .expect(200);

    const del = await api().delete('/v1/waitlist/me').set(site).set('cookie', cookie).expect(204);
    expect(([] as string[]).concat(del.headers['set-cookie'] ?? []).join(';')).toMatch(
      /eb_at=;.*Expires=Thu, 01 Jan 1970/,
    );

    const db = ctx.app.db;
    const after = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after).toMatchObject({
      phone: null,
      email: null,
      firstName: '',
      referralCode: null,
      status: 'deleted',
    });
    expect(after.deletedAt).not.toBeNull();
    expect(await db.surveyResponse.findUnique({ where: { id: link.responseId } })).toBeNull();
    expect(await db.waitlistProfile.findUnique({ where: { userId: user.id } })).toBeNull();
    expect(await db.waitlistSignup.count({ where: { userId: user.id } })).toBe(0);
    expect(await db.refreshToken.count({ where: { userId: user.id } })).toBe(0);
    const invitedUser = await db.user.findUniqueOrThrow({ where: { phone: invited.phone } });
    expect(
      (await db.waitlistProfile.findUniqueOrThrow({ where: { userId: invitedUser.id } }))
        .referredById,
    ).toBeNull();
    // Choices still granted are closed off; the record of what was agreed stays.
    const consents = await db.consent.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'asc' },
      select: { purpose: true, granted: true },
    });
    expect(consents.filter((c) => c.purpose === 'marketing').at(-1)?.granted).toBe(false);
    expect(consents.filter((c) => c.purpose === 'research_contact').at(-1)?.granted).toBe(false);

    // The old access token opens nothing, and repeating the delete is harmless.
    await api().get('/v1/waitlist/me').set(site).set('cookie', cookie).expect(401);
    await api().delete('/v1/waitlist/me').set(site).set('cookie', cookie).expect(204);

    // The number is free again; it starts a new account with a new early bird number.
    expect((await signIn(phone, 'login')).body.registered).toBe(false);
    const again = await member('customer');
    expect(again.me.signups[0]?.number ?? 0).toBeGreaterThan(number);
  });

  it('refuses to delete an account that still runs a store, keeping everything', async () => {
    await fx.zone();
    const s = await fx.store();
    await expect(
      ctx.app.db.$transaction((tx) => deleteAccount(tx, s.ownerId)),
    ).rejects.toMatchObject({ code: 'CONFLICT', details: { reasons: ['merchant_staff'] } });
    const owner = await ctx.app.db.user.findUniqueOrThrow({ where: { id: s.ownerId } });
    expect(owner.deletedAt).toBeNull();
    expect(owner.phone).not.toBeNull();
  });

  it('needs the site header and a waitlist session', async () => {
    const { cookie } = await member();
    await api().delete('/v1/waitlist/me').set('cookie', cookie).expect(403);
    await api().delete('/v1/waitlist/me').set(site).expect(401);
  });
});
