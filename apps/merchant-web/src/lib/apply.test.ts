import { UNSET_STORE_LOCATION } from '@ebalangay/shared';
import { describe, expect, it } from 'vitest';
import { type ApplicationFacts, finishedSteps, pageAfter } from './apply';

const empty: ApplicationFacts = {
  businessType: 'pharmacy',
  location: UNSET_STORE_LOCATION,
  documents: [],
  weekly: [],
  payoutAccounts: [],
  plan: null,
};
const docs = (...types: string[]) => types.map((type) => ({ type, status: 'pending' }));

describe('finishedSteps', () => {
  it('a new draft has only the basics', () => {
    expect(finishedSteps(empty)).toEqual(['basics']);
  });
  it('a pharmacy needs its FDA licence, and refused documents do not count', () => {
    const four = docs('valid_id', 'mayors_permit', 'sec', 'bir');
    expect(finishedSteps({ ...empty, documents: four })).toEqual(['basics']);
    expect(finishedSteps({ ...empty, businessType: 'retail', documents: four })).toContain(
      'documents',
    );
    const refused = [...four, { type: 'fda_ltp', status: 'rejected' }];
    expect(finishedSteps({ ...empty, documents: refused })).toEqual(['basics']);
  });
  it('a pin, hours, an account and a plan finish the rest', () => {
    const full = {
      ...empty,
      location: { lat: 8.95, lng: 125.54 },
      weekly: [{}],
      payoutAccounts: [{}],
      plan: {},
    };
    expect(finishedSteps(full)).toEqual(['basics', 'location', 'hours', 'payout', 'plan']);
  });
});

it('steps lead to the status page', () => {
  expect(pageAfter('basics')).toBe('documents');
  expect(pageAfter('plan')).toBe('status');
});
