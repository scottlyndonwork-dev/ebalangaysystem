import { describe, expect, it } from 'vitest';
import {
  isAccessTokenFresh,
  parseSessionCookies,
  safeNextPath,
  serializeSessionCookie,
} from './session.js';

const token = (exp: unknown) => `h.${Buffer.from(JSON.stringify({ exp })).toString('base64url')}.s`;

describe('isAccessTokenFresh', () => {
  const now = 1_000_000_000_000;
  it('needs an expiry comfortably in the future', () => {
    expect(isAccessTokenFresh(token(now / 1000 + 60), now)).toBe(true);
    expect(isAccessTokenFresh(token(now / 1000 + 10), now)).toBe(false);
    expect(isAccessTokenFresh(token('soon'), now)).toBe(false);
    for (const bad of [undefined, '', 'abc', 'a.%%%.c']) {
      expect(isAccessTokenFresh(bad, now)).toBe(false);
    }
  });
});

describe('session cookies', () => {
  it('re-issues only session cookies, for this site', () => {
    const cookies = parseSessionCookies([
      'eb_rt=abc.d=; Domain=.ebalangay.ph; Path=/v1/auth; Expires=Wed, 01 Jan 2031 00:00:00 GMT; HttpOnly; SameSite=Strict',
      'other=1; Path=/',
    ]);
    expect(cookies).toHaveLength(1);
    const [c] = cookies;
    if (!c) throw new Error('missing');
    expect(serializeSessionCookie(c, true)).toBe(
      'eb_rt=abc.d=; Path=/; Expires=Wed, 01 Jan 2031 00:00:00 GMT; HttpOnly; SameSite=Lax; Secure',
    );
    expect(serializeSessionCookie(c, false)).not.toContain('Secure');
  });
});

describe('safeNextPath', () => {
  it('keeps paths on this site', () => {
    expect(safeNextPath('/s/1/orders?tab=new')).toBe('/s/1/orders?tab=new');
  });
  it.each([
    null,
    '',
    'https://evil.test',
    '//evil.test',
    '/\\evil.test',
    '/a\\b',
    '/\t/evil.test',
    '/login?next=/x',
    '/api/v1/me',
  ])('refuses %j', (next) => {
    expect(safeNextPath(next)).toBe('/');
  });
});
