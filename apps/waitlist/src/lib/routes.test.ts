import { describe, expect, it } from 'vitest';
import { landingPath } from './routes';

describe('landingPath', () => {
  it('maps language and role to the four landing pages', () => {
    expect(landingPath('en', 'customer')).toBe('/');
    expect(landingPath('en', 'merchant_owner')).toBe('/negosyo');
    expect(landingPath('ceb', 'customer')).toBe('/ceb');
    expect(landingPath('ceb', 'merchant_owner')).toBe('/ceb/negosyo');
  });
});

describe('flow paths', () => {
  it('keep the language prefix', async () => {
    const { joinPath, loginPath, mePath, questionsPath } = await import('./routes');
    expect(joinPath('en')).toBe('/join');
    expect(joinPath('ceb')).toBe('/ceb/join');
    expect(loginPath('ceb')).toBe('/ceb/login');
    expect(questionsPath('en')).toBe('/join/questions');
    expect(questionsPath('ceb')).toBe('/ceb/join/questions');
    expect(mePath('en')).toBe('/me');
    expect(mePath('ceb')).toBe('/ceb/me');
  });
});
