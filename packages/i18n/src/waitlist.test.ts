import { SURVEY_QUESTIONS } from '@ebalangay/shared';
import { describe, expect, it } from 'vitest';
import { waitlistCeb } from './locales/waitlist/ceb.js';
import { waitlistEn } from './locales/waitlist/en.js';
import { fill, waitlistStrings } from './waitlist.js';

type Tree = { [k: string]: string | Tree };
const leaves = (t: Tree, prefix = ''): [string, string][] =>
  Object.entries(t).flatMap(([k, v]) =>
    typeof v === 'string' ? [[`${prefix}${k}`, v]] : leaves(v, `${prefix}${k}.`),
  );
const placeholders = (s: string) => [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();

describe('waitlist strings', () => {
  it('Bisaya has every English key and the same placeholders', () => {
    const en = new Map(leaves(waitlistEn as unknown as Tree));
    const ceb = new Map(leaves(waitlistCeb as unknown as Tree));
    expect([...ceb.keys()].sort()).toEqual([...en.keys()].sort());
    for (const [key, text] of en) {
      expect(placeholders(must(ceb.get(key))), key).toEqual(placeholders(text));
      expect(must(ceb.get(key)).trim(), key).not.toBe('');
    }
  });

  it('keeps the lines the brief fixed', () => {
    const ceb = waitlistStrings('ceb');
    expect(ceb.role.customer).toBe('Customer ko');
    expect(ceb.role.business).toBe('Naa koy negosyo');
    expect(ceb.hero.customer.headline).toBe(
      'Palit sa mga tindahan sa Butuan bisan naa ra ka sa balay.',
    );
    expect(ceb.hero.business.headline).toBe(
      'Usa ra ka app para sa tindahan, online nga baligya ug restock.',
    );
    expect(ceb.header.reserve).toBe('I-reserve akong account');
    expect(ceb.survey.intro.about).toBe('Mga usa ka minuto lang. Tabangi mi nga masakto ni.');
    expect(ceb.survey.intro.skip).toBe('Laktawan sa karon');
    expect(ceb.join.details.customerHeading.startsWith('Naka-reserve na imong account.')).toBe(
      true,
    );
  });

  it('texts carry no links or web addresses', () => {
    for (const locale of ['en', 'ceb'] as const) {
      for (const text of Object.values(waitlistStrings(locale).sms)) {
        expect(text).not.toMatch(/https?:|www\.|\.ph\b|\.com\b/i);
      }
    }
  });

  it('has a question and every option for each survey question', () => {
    for (const t of [waitlistEn, waitlistCeb]) {
      for (const [role, questions] of Object.entries(SURVEY_QUESTIONS)) {
        const set = (role === 'customer'
          ? t.survey.customer
          : t.survey.business) as unknown as Record<
          string,
          { q?: string; o?: Record<string, string> }
        >;
        for (const q of questions) {
          expect(set[q.id]?.q, `${role}.${q.id}`).toBeTruthy();
          const labels = q.kind === 'pick' ? set[q.from]?.o : set[q.id]?.o;
          const options = q.kind === 'pick' ? [] : q.options;
          for (const o of options) expect(labels?.[o], `${role}.${q.id}.${o}`).toBeTruthy();
          if (q.kind !== 'pick')
            expect(Object.keys(labels ?? {}).sort()).toEqual([...options].sort());
        }
      }
    }
  });

  it('fills placeholders and leaves unknown ones', () => {
    expect(fill('Hi {{name}}, {{n}} {{x}}', { name: 'Ana', n: 3 })).toBe('Hi Ana, 3 {{x}}');
  });
});

function must<T>(v: T | undefined): T {
  if (v === undefined) throw new Error('missing');
  return v;
}

describe('waitlist legal drafts', () => {
  it('use only the config placeholders the page knows', async () => {
    const { waitlistPrivacyEn, waitlistTermsEn } = await import('./waitlist.js');
    const text = JSON.stringify([waitlistPrivacyEn, waitlistTermsEn]);
    expect(new Set(placeholders(text))).toEqual(new Set(['contactEmail', 'legalName']));
  });
});
