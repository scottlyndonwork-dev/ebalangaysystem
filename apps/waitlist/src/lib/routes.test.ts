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
