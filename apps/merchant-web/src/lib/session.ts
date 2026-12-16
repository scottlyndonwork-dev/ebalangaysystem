/** Cookie rules for the web session. Pure helpers: used by proxy.ts and the /api route. */

export const ACCESS_COOKIE = 'eb_at';
export const REFRESH_COOKIE = 'eb_rt';
const SESSION_COOKIES = new Set([ACCESS_COOKIE, REFRESH_COOKIE]);

/** Refresh slightly early so a token can't expire between the check and the API call. */
const EXPIRY_LEEWAY_MS = 30_000;

/** Reads `exp` only. The API verifies the signature on every request. */
export function isAccessTokenFresh(token: string | undefined, now = Date.now()): boolean {
  const payload = token?.split('.')[1];
  if (!payload) return false;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as { exp?: unknown };
    return typeof claims.exp === 'number' && claims.exp * 1000 - EXPIRY_LEEWAY_MS > now;
  } catch {
    return false;
  }
}

export interface SessionCookie {
  name: string;
  value: string;
  expires: Date;
}

/** Session cookies out of the API's Set-Cookie headers; everything else is dropped. */
export function parseSessionCookies(setCookie: readonly string[]): SessionCookie[] {
  return setCookie.flatMap((line) => {
    const [pair = '', ...attributes] = line.split(';').map((p) => p.trim());
    const eq = pair.indexOf('=');
    const name = pair.slice(0, eq);
    if (eq < 1 || !SESSION_COOKIES.has(name)) return [];
    const expires = attributes.find((a) => /^expires=/i.test(a))?.slice('expires='.length);
    const at = new Date(expires ?? 0);
    return [
      { name, value: pair.slice(eq + 1), expires: Number.isNaN(at.getTime()) ? new Date(0) : at },
    ];
  });
}

/**
 * Re-issues a cookie for this site. Path=/ lets proxy.ts renew the session on navigation;
 * the refresh token is still only ever forwarded to the API's refresh and logout routes.
 */
export function serializeSessionCookie(c: SessionCookie, secure: boolean): string {
  return [
    `${c.name}=${c.value}`,
    'Path=/',
    `Expires=${c.expires.toUTCString()}`,
    'HttpOnly',
    'SameSite=Lax',
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}

export const expiredSessionCookies = (): SessionCookie[] =>
  [...SESSION_COOKIES].map((name) => ({ name, value: '', expires: new Date(0) }));

/** Only same-site paths, so ?next= can't send people to another website. */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !/^\/(?![/\\])/.test(next) || /[\\\p{Cc}]/u.test(next)) return '/';
  return /^\/(login|api)(\/|\?|$)/.test(next) ? '/' : next;
}
