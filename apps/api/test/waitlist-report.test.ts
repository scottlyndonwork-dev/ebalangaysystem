import { randomUUID } from 'node:crypto';
import { BUTUAN_BARANGAYS, type SurveyAnswers } from '@ebalangay/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  answerTable,
  checks,
  funnel,
  toCsv,
  type EventRow,
  type ResponseRow,
} from '../src/modules/waitlist/report.js';
import { buildTestApp } from './helpers.js';

const site = { 'x-app-platform': 'waitlist' };
const code = BUTUAN_BARANGAYS[0]?.code ?? '';

describe('POST /v1/waitlist/events', () => {
  let ctx: Awaited<ReturnType<typeof buildTestApp>>;
  beforeAll(async () => {
    ctx = await buildTestApp({ env: { RATE_LIMIT_ENABLED: 'false' } });
  });
  afterAll(() => ctx.close());

  it('stores an anonymous event with its dimensions and nothing else', async () => {
    const sessionId = randomUUID();
    await request(ctx.app.server)
      .post('/v1/waitlist/events')
      .set(site)
      .send({
        sessionId,
        name: 'question_answered',
        role: 'customer',
        source: 'facebook',
        campaign: 'launch',
        barangayCode: code,
        questionId: 'orders30',
        phone: '+639171234567',
      })
      .expect(204);
    const rows = await ctx.app.db.waitlistEvent.findMany({ where: { sessionId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      name: 'question_answered',
      role: 'customer',
      source: 'facebook',
      campaign: 'launch',
      barangayCode: code,
      questionId: 'orders30',
    });
    expect(JSON.stringify(rows[0])).not.toContain('917');
  });

  it('refuses unknown events and question ids', async () => {
    const sessionId = randomUUID();
    const post = (body: object) =>
      request(ctx.app.server).post('/v1/waitlist/events').set(site).send(body);
    await post({ sessionId, name: 'page_view' }).expect(400);
    await post({ sessionId, name: 'question_answered', questionId: 'name' }).expect(400);
    await post({ sessionId: 'x', name: 'landing_viewed' }).expect(400);
    expect(await ctx.app.db.waitlistEvent.count({ where: { sessionId } })).toBe(0);
  });
});

describe('waitlist report', () => {
  const ev = (sessionId: string, name: string, extra: Partial<EventRow> = {}): EventRow => ({
    sessionId,
    name,
    role: 'customer',
    source: null,
    barangayCode: null,
    ...extra,
  });

  it('counts visits per step, giving earlier steps the barangay from the details', () => {
    const rows = funnel([
      ev('a', 'landing_viewed', { source: 'fb' }),
      ev('a', 'landing_viewed', { source: 'fb' }),
      ev('a', 'number_submitted', { source: 'fb' }),
      ev('a', 'details_completed', { source: 'fb', barangayCode: code }),
      ev('b', 'landing_viewed', { role: 'merchant_owner' }),
    ]);
    const get = (dimension: string, value: string, step: string) =>
      rows.find((r) => r.dimension === dimension && r.value === value && r.step === step)?.sessions;
    expect(get('all', 'all', 'landing_viewed')).toBe(2);
    expect(get('all', 'all', 'number_submitted')).toBe(1);
    expect(get('role', 'merchant_owner', 'landing_viewed')).toBe(1);
    expect(get('source', 'fb', 'landing_viewed')).toBe(1);
    expect(get('source', '(none)', 'landing_viewed')).toBe(1);
    const name = BUTUAN_BARANGAYS[0]?.name ?? '';
    expect(get('barangay', name, 'landing_viewed')).toBe(1);
    expect(get('barangay', '(not given)', 'landing_viewed')).toBe(1);
    // Steps keep the brief's order within each group.
    const all = rows.filter((r) => r.dimension === 'all').map((r) => r.step);
    expect(all).toEqual(['landing_viewed', 'number_submitted', 'details_completed']);
  });

  const resp = (
    role: ResponseRow['role'],
    answers: SurveyAnswers,
    barangayCode: string | null = code,
  ): ResponseRow => ({ role, barangayCode, outsideButuan: barangayCode === null, answers });

  it('gives every option a count and a percent of everyone who completed', () => {
    const rows = answerTable('customer', [
      resp('customer', { orders30: 'three_five', problems: ['scam', 'late_reply'], worst: 'scam' }),
      resp('customer', { orders30: 'none', problems: ['none'], worst: null, action: null }),
      resp('customer', { orders30: null, fixFirst: 'My name is Ana, call 0917…' }),
      resp('merchant_owner', { cost: 'from_500' }),
    ]);
    const row = (q: string, o: string) => rows.find((r) => r.questionId === q && r.option === o);
    expect(row('orders30', 'three_five')).toMatchObject({
      count: 1,
      percent: 33.3,
      answered: 2,
      completed: 3,
    });
    expect(row('problems', 'scam')?.count).toBe(1);
    expect(row('problems', 'none')?.count).toBe(1);
    // "Most" lists the real problems only.
    expect(row('worst', 'none')).toBeUndefined();
    expect(row('worst', 'scam')).toMatchObject({ count: 1, answered: 1 });
    // Free text is counted, never printed.
    expect(row('fixFirst', '(wrote something)')?.count).toBe(1);
    expect(JSON.stringify(rows)).not.toContain('Ana');
  });

  it('runs the checks on Butuan answers, with "not enough answers yet" below the minimum', () => {
    const business = (n: number, answers: SurveyAnswers) =>
      Array.from({ length: n }, () => resp('merchant_owner', answers));
    const rows = checks([
      ...business(30, {
        problems: ['stockout', 'supplier_hours'],
        cost: 'from_500',
        appSpend: 'zero',
      }),
      // No problems: skipped the follow-up, still counted in the total.
      ...business(20, { problems: ['none'], cost: null, appSpend: 'from_200' }),
      // Outside Butuan: left out.
      ...Array.from({ length: 40 }, () =>
        resp('merchant_owner', { problems: ['stockout', 'utang'] }, null),
      ),
      ...Array.from({ length: 10 }, () => resp('customer', { orders30: 'six_plus' })),
    ]);
    const get = (id: string) => rows.find((r) => r.id === id);
    expect(get('business_two_problems')).toMatchObject({
      result: 60,
      passMark: 60,
      completed: 50,
      status: 'pass',
    });
    expect(get('business_lost_500')).toMatchObject({ result: 60, status: 'pass' });
    expect(get('business_paying_app')).toMatchObject({ result: 40, status: 'pass' });
    expect(get('business_supplier_hours')).toMatchObject({ result: 60, status: 'pass' });
    expect(get('customer_three_orders')).toMatchObject({
      result: 100,
      completed: 10,
      minimum: 150,
      status: 'not enough answers yet',
    });

    const fewer = checks(business(49, { problems: ['stockout', 'utang'] }));
    expect(fewer.find((r) => r.id === 'business_two_problems')?.status).toBe(
      'not enough answers yet',
    );
    const below = checks(business(50, { problems: ['stockout'] }));
    expect(below.find((r) => r.id === 'business_two_problems')?.status).toBe('below');
  });

  it('writes a CSV that a spreadsheet cannot turn into a formula', () => {
    const csv = toCsv(
      funnel([ev('a', 'landing_viewed', { source: '=HYPERLINK("x")' })]),
      [],
      checks([]),
    );
    expect(csv).toContain('"\'=HYPERLINK(""x"")"');
    expect(csv.split('\n')[0]).toBe('section,dimension,value,step,visits');
    expect(csv).toContain('Businesses that lost ₱500 or more last month');
  });
});
