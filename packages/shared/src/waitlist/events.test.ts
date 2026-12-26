import { describe, expect, it } from 'vitest';
import { BUTUAN_BARANGAYS } from './barangays.js';
import { waitlistEventInputSchema } from './events.js';

const sessionId = '6f1c2b8e-8d3a-4f0e-9a4b-2c1d3e4f5a6b';

describe('waitlistEventInputSchema', () => {
  it('accepts the funnel events with their dimensions', () => {
    expect(
      waitlistEventInputSchema.safeParse({
        sessionId,
        name: 'details_completed',
        role: 'customer',
        source: 'facebook',
        barangayCode: BUTUAN_BARANGAYS[0]?.code,
      }).success,
    ).toBe(true);
    expect(
      waitlistEventInputSchema.safeParse({
        sessionId,
        name: 'question_answered',
        questionId: 'orders30',
      }).success,
    ).toBe(true);
    expect(
      waitlistEventInputSchema.safeParse({
        sessionId,
        name: 'landing_viewed',
        barangayCode: 'outside',
      }).success,
    ).toBe(true);
  });

  it('refuses unknown names, question ids, barangays and stray fields as data', () => {
    const bad = [
      { sessionId, name: 'page_view' },
      { sessionId: 'abc', name: 'landing_viewed' },
      { sessionId, name: 'question_answered' },
      { sessionId, name: 'question_answered', questionId: 'phone' },
      { sessionId, name: 'landing_viewed', questionId: 'orders30' },
      { sessionId, name: 'landing_viewed', barangayCode: '123' },
    ];
    for (const input of bad) expect(waitlistEventInputSchema.safeParse(input).success).toBe(false);
    const parsed = waitlistEventInputSchema.parse({
      sessionId,
      name: 'share_tapped',
      phone: '0917',
    });
    expect(parsed).not.toHaveProperty('phone');
  });
});
