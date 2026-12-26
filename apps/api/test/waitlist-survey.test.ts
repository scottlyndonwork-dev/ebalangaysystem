import {
  BUTUAN_BARANGAYS,
  SURVEY_VERSION,
  waitlistMeSchema,
  waitlistSurveySchema,
  type WaitlistSurvey,
} from '@ebalangay/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ageOtps, buildTestApp, randomIp, randomPhone } from './helpers.js';

type Ctx = Awaited<ReturnType<typeof buildTestApp>>;
const site = { 'x-app-platform': 'waitlist' };
const barangay = BUTUAN_BARANGAYS[0]?.code ?? '';

let ctx: Ctx;
const api = () => request(ctx.app.server);

const cookiesOf = (res: request.Response) =>
  ([] as string[])
    .concat(res.headers['set-cookie'] ?? [])
    .map((c) => c.split(';')[0])
    .join('; ');

async function signIn(
  phone: string,
  mode: 'join' | 'login',
  role: 'customer' | 'merchant_owner' = 'customer',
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
    .send({ phone, code: ctx.sms.lastCodeFor(phone), mode, role })
    .expect(200);
  return { body: res.body as { next?: string }, cookie: cookiesOf(res) };
}

/** Joined with details done, ready for the questions. */
async function member(role: 'customer' | 'merchant_owner' = 'customer') {
  const phone = randomPhone();
  const { cookie } = await signIn(phone, 'join', role);
  await api()
    .put('/v1/waitlist/me/details')
    .set(site)
    .set('cookie', cookie)
    .send({
      firstName: 'Ana',
      barangayCode: barangay,
      ...(role === 'merchant_owner'
        ? { businessName: 'Ana Store', businessType: 'sari_sari' }
        : {}),
    })
    .expect(200);
  return { phone, cookie };
}

const call = (cookie: string) => ({
  get: (role: string) => api().get(`/v1/waitlist/survey/${role}`).set(site).set('cookie', cookie),
  start: (role: string) =>
    api().post(`/v1/waitlist/survey/${role}/start`).set(site).set('cookie', cookie),
  answer: (role: string, id: string, value: unknown) =>
    api()
      .put(`/v1/waitlist/survey/${role}/answers/${id}`)
      .set(site)
      .set('cookie', cookie)
      .send({ value }),
  finish: (role: string, body: Record<string, unknown>) =>
    api().post(`/v1/waitlist/survey/${role}/finish`).set(site).set('cookie', cookie).send(body),
});

const parse = (res: request.Response): WaitlistSurvey => waitlistSurveySchema.parse(res.body);

const responseOf = (phone: string, role: 'customer' | 'merchant_owner') =>
  ctx.app.db.surveyResponse.findFirstOrThrow({
    where: { role, link: { user: { phone } } },
  });

beforeAll(async () => {
  ctx = await buildTestApp({ env: { RATE_LIMIT_ENABLED: 'false' } });
});
afterAll(() => ctx.close());

describe('waitlist questionnaire', () => {
  it('starts once, with this person\'s shuffled problem order and "None of these" last', async () => {
    const { phone, cookie } = await member();
    const s = call(cookie);
    expect(parse(await s.get('customer').expect(200))).toMatchObject({
      started: false,
      completed: false,
      answers: {},
    });
    const first = parse(await s.start('customer').expect(200));
    const again = parse(await s.start('customer').expect(200));
    expect(first.started).toBe(true);
    expect(first.version).toBe(SURVEY_VERSION);
    expect(again.orderShown).toEqual(first.orderShown);
    expect(first.orderShown.problems).toHaveLength(8);
    expect(first.orderShown.problems?.at(-1)).toBe('none');
    const row = await responseOf(phone, 'customer');
    expect(row.id).not.toBe('');
    expect(row.orderShown).toEqual(first.orderShown);
    expect(await ctx.app.db.surveyResponseLink.count({ where: { user: { phone } } })).toBe(1);
  });

  it('saves each answer as it is given and applies the rules on the server', async () => {
    const { phone, cookie } = await member();
    const s = call(cookie);
    await s.start('customer').expect(200);
    await s.answer('customer', 'orders30', 'one_two').expect(200);
    await s.answer('customer', 'lastOrder', null).expect(200);
    const one = parse(await s.answer('customer', 'problems', ['scam']).expect(200));
    expect(one.answers).toMatchObject({ problems: ['scam'], worst: 'scam' });
    // "Most" is not asked with one problem; anything else is refused.
    await s.answer('customer', 'worst', 'scam').expect(400);
    await s.answer('customer', 'action', 'waited').expect(200);
    const none = parse(await s.answer('customer', 'problems', ['none']).expect(200));
    expect(none.answers).toEqual({ orders30: 'one_two', lastOrder: null, problems: ['none'] });
    await s.answer('customer', 'action', 'waited').expect(400);
    await s.answer('customer', 'buys', ['groceries', 'medicine', 'clothes']).expect(400);
    await s.answer('customer', 'problems', ['none', 'scam']).expect(400);
    await s.answer('customer', 'nope', 'x').expect(400);
    const row = await responseOf(phone, 'customer');
    expect(row.answers).toEqual({ orders30: 'one_two', lastOrder: null, problems: ['none'] });
    expect(row.completedAt).toBeNull();
  });

  it('keeps answers with no name or number; the link is the only tie', async () => {
    const { phone, cookie } = await member();
    await call(cookie).start('customer').expect(200);
    const row = await responseOf(phone, 'customer');
    expect(Object.keys(row).sort()).toEqual(
      [
        'answers',
        'barangayCode',
        'completedAt',
        'id',
        'orderShown',
        'outsideButuan',
        'role',
        'startedAt',
        'surveyVersion',
        'updatedAt',
      ].sort(),
    );
    expect(row.barangayCode).toBe(barangay);
  });

  it('sends people back to the questions after leaving halfway, and not once finished', async () => {
    const { phone, cookie } = await member();
    const s = call(cookie);
    await s.start('customer').expect(200);
    await s.answer('customer', 'orders30', 'none').expect(200);
    expect((await signIn(phone, 'login')).body.next).toBe('questions');
    expect(
      waitlistMeSchema.parse(
        (await api().get('/v1/waitlist/me').set(site).set('cookie', cookie)).body,
      ).next,
    ).toBe('questions');

    const done = parse(
      await s.finish('customer', { fixFirst: '  Faster replies  ', contact: false }).expect(200),
    );
    expect(done.completed).toBe(true);
    expect(done.answers.fixFirst).toBe('Faster replies');
    expect((await signIn(phone, 'login')).body.next).toBe('me');
    // Finished questions don't change any more.
    await s.answer('customer', 'orders30', 'one_two').expect(409);
    await s.finish('customer', { contact: true }).expect(409);
  });

  it('records research contact as its own append-only choice', async () => {
    const { phone, cookie } = await member();
    const s = call(cookie);
    await s.start('customer').expect(200);
    expect(parse(await s.finish('customer', { contact: false }).expect(200)).contact).toBe(false);
    const user = await ctx.app.db.user.findUniqueOrThrow({
      where: { phone },
      include: { consents: true },
    });
    expect(user.consents.filter((c) => c.purpose === 'research_contact')).toHaveLength(0);

    const other = await member();
    const t = call(other.cookie);
    await t.start('customer').expect(200);
    expect(parse(await t.finish('customer', { contact: true }).expect(200)).contact).toBe(true);
    const consents = await ctx.app.db.consent.findMany({
      where: { user: { phone: other.phone }, purpose: 'research_contact' },
    });
    expect(consents).toHaveLength(1);
    expect(consents[0]?.granted).toBe(true);
  });

  it('runs the business set with its own rules', async () => {
    const { phone, cookie } = await member('merchant_owner');
    const s = call(cookie);
    await s.start('merchant_owner').expect(200);
    await s.answer('merchant_owner', 'recordSales', ['notebook', 'pos_app']).expect(200);
    await s.answer('merchant_owner', 'problems', ['utang', 'stockout']).expect(200);
    await s.answer('merchant_owner', 'worst', 'stockout').expect(200);
    await s.answer('merchant_owner', 'worst', 'commissions').expect(400);
    await s.answer('merchant_owner', 'cost', 'time').expect(200);
    await s.answer('merchant_owner', 'appSpend', 'zero').expect(200);
    await s.finish('merchant_owner', { contact: false }).expect(200);
    const row = await responseOf(phone, 'merchant_owner');
    expect(row.answers).toMatchObject({ worst: 'stockout', cost: 'time' });
    expect(row.completedAt).not.toBeNull();
  });

  it('gives each role its own set, only to people who joined with it', async () => {
    const { phone, cookie } = await member();
    const s = call(cookie);
    await s.get('merchant_owner').expect(403);
    await s.start('merchant_owner').expect(403);
    // Joining as a business too opens the business set; the two are separate responses.
    const both = await signIn(phone, 'join', 'merchant_owner');
    const b = call(both.cookie);
    await b.start('merchant_owner').expect(200);
    await b.start('customer').expect(200);
    const links = await ctx.app.db.surveyResponseLink.findMany({
      where: { user: { phone } },
      include: { response: true },
    });
    expect(links.map((l) => l.response.role).sort()).toEqual(['customer', 'merchant_owner']);
  });

  it('needs a start before answers and a waitlist session for everything', async () => {
    const { cookie } = await member();
    await call(cookie).answer('customer', 'orders30', 'none').expect(409);
    await call(cookie).finish('customer', { contact: false }).expect(409);
    await call('').get('customer').expect(401);
    await call(cookie).get('rider').expect(400);
  });
});
