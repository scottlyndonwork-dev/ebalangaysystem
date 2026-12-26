import { waitlistStrings } from '@ebalangay/i18n/waitlist';
import { describe, expect, it } from 'vitest';
import { facebookShareUrl, shareLink, shareText } from './share';

describe('share', () => {
  it('builds the personal link from the code, never a number', () => {
    expect(shareLink('https://ebalangay.ph/', 'http://localhost:3002', 'en', 'Ab12Cd')).toBe(
      'https://ebalangay.ph/?ref=Ab12Cd',
    );
    expect(shareLink('', 'http://localhost:3002', 'ceb', 'Ab12Cd')).toBe(
      'http://localhost:3002/ceb?ref=Ab12Cd',
    );
  });

  it('uses the brief text, ending citywide when opening by barangay is off', () => {
    const t = waitlistStrings('en');
    expect(shareText(t, true, 'L')).toBe(
      "I just reserved my eBalangay account. It's a new app for ordering from local stores in Butuan. Join so our barangay opens first: L",
    );
    expect(shareText(t, false, 'L')).toMatch(/Reserve yours: L$/);
  });

  it('links Facebook to the encoded page', () => {
    expect(facebookShareUrl('https://x.ph/?ref=A')).toBe(
      'https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Fx.ph%2F%3Fref%3DA',
    );
  });
});
