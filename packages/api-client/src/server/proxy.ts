import { ErrorCode, Headers as H } from '@ebalangay/shared';
import {
  ACCESS_COOKIE,
  expiredSessionCookies,
  parseSessionCookies,
  REFRESH_COOKIE,
  serializeSessionCookie,
} from './session.js';
import { apiUrl, isProduction, upstreamHeaders } from './upstream.js';

/**
 * Browser → web app server → API. Tokens stay in httpOnly cookies and never reach page
 * scripts. Each app checks its own paths and body limits first, then calls proxyToApi.
 */

export const REFRESH_PATH = '/v1/auth/refresh';
export const LOGOUT_PATH = '/v1/auth/logout';
const REQUEST_HEADERS = ['accept', 'content-type', H.IDEMPOTENCY_KEY];
const RESPONSE_HEADERS = ['content-type', 'content-disposition', 'retry-after', 'x-request-id'];

export const proxyError = (status: number, code: ErrorCode, message: string) =>
  Response.json({ error: { code, message } }, { status, headers: { 'cache-control': 'no-store' } });

/** Value of one cookie from the request's Cookie header. */
export function requestCookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.get('cookie') ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return undefined;
}

/**
 * Refuses requests another website could have sent. Pages send the app's own header, which
 * a cross-site page can't add without a CORS preflight that is never granted.
 */
export function isSameSiteCall(req: Request, appPlatform: string): boolean {
  const site = req.headers.get('sec-fetch-site');
  return req.headers.get(H.APP_PLATFORM) === appPlatform && (!site || site === 'same-origin');
}

export async function proxyToApi(
  req: Request,
  opts: {
    appPlatform: string;
    path: string;
    search: string;
    body: ArrayBuffer | null;
    timeoutMs: number;
  },
): Promise<Response> {
  const { path } = opts;
  const headers = new Headers(upstreamHeaders(req.headers, opts.appPlatform));
  for (const name of REQUEST_HEADERS) {
    const value = req.headers.get(name);
    if (value) headers.set(name, value);
  }
  const access = requestCookie(req, ACCESS_COOKIE);
  if (access) headers.set('authorization', `Bearer ${access}`);
  const refresh = requestCookie(req, REFRESH_COOKIE);
  if (refresh && (path === REFRESH_PATH || path === LOGOUT_PATH)) {
    headers.set('cookie', `${REFRESH_COOKIE}=${refresh}`);
  }

  let upstream: Response | null = null;
  try {
    upstream = await fetch(`${apiUrl()}${path}${opts.search}`, {
      method: req.method,
      headers,
      body: opts.body?.byteLength ? opts.body : undefined,
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(opts.timeoutMs),
    });
  } catch {
    // Answered below.
  }

  const res = upstream
    ? new Response([204, 304].includes(upstream.status) ? null : upstream.body, {
        status: upstream.status,
      })
    : proxyError(503, ErrorCode.SERVICE_UNAVAILABLE, 'API unreachable');
  for (const name of RESPONSE_HEADERS) {
    const value = upstream?.headers.get(name);
    if (value) res.headers.set(name, value);
  }
  res.headers.set('cache-control', 'no-store');

  const signedOut =
    path === LOGOUT_PATH || (path === REFRESH_PATH && upstream !== null && upstream.status === 401);
  const cookies = signedOut
    ? expiredSessionCookies()
    : parseSessionCookies(upstream?.headers.getSetCookie() ?? []);
  for (const c of cookies) {
    res.headers.append('set-cookie', serializeSessionCookie(c, isProduction));
  }
  return res;
}
