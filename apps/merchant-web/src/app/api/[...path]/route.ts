import { ErrorCode, Headers as H } from '@ebalangay/shared';
import { type NextRequest, NextResponse } from 'next/server';
import {
  ACCESS_COOKIE,
  expiredSessionCookies,
  parseSessionCookies,
  REFRESH_COOKIE,
  serializeSessionCookie,
} from '@/lib/session';
import { APP_PLATFORM, apiUrl, isProduction, upstreamHeaders } from '@/lib/upstream';

/** Browser → here → API. Tokens stay in httpOnly cookies and never reach page scripts. */

const REFRESH_PATH = '/v1/auth/refresh';
const LOGOUT_PATH = '/v1/auth/logout';
/** Documents and store images upload straight to storage; only these files pass through here. */
const MAX_BODY_BYTES = 1024 * 1024;
const FILE_PATH = /^\/v1\/merchants\/[^/]+\/(products\/[^/]+\/images|catalog\/import)$/;
/** The hosting refuses bodies over 4.5 MB. */
const MAX_FILE_BODY_BYTES = 4 * 1024 * 1024;
/** A large CSV import is written in one go and can take a while. */
const SLOW_PATH = /^\/v1\/merchants\/[^/]+\/catalog\/import$/;
export const maxDuration = 130;
const REQUEST_HEADERS = ['accept', 'content-type', H.IDEMPOTENCY_KEY];
const RESPONSE_HEADERS = ['content-type', 'content-disposition', 'retry-after', 'x-request-id'];

const fail = (status: number, code: ErrorCode, message: string) =>
  NextResponse.json({ error: { code, message } }, { status });

async function handle(req: NextRequest): Promise<Response> {
  const path = req.nextUrl.pathname.slice('/api'.length);
  if (!/^\/v1\/(?!admin(\/|$)|webhooks(\/|$))/.test(path) || /%2f|%5c|%2e/i.test(path)) {
    return fail(404, ErrorCode.NOT_FOUND, 'Not found');
  }
  // Another website can't send this header without a CORS preflight, which is never granted.
  const site = req.headers.get('sec-fetch-site');
  if (req.headers.get(H.APP_PLATFORM) !== APP_PLATFORM || (site && site !== 'same-origin')) {
    return fail(403, ErrorCode.FORBIDDEN, 'Cross-site request refused');
  }

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const maxBytes = FILE_PATH.test(path) ? MAX_FILE_BODY_BYTES : MAX_BODY_BYTES;
  if (Number(req.headers.get('content-length') ?? 0) > maxBytes) {
    return fail(413, ErrorCode.VALIDATION_FAILED, 'Request too large');
  }
  const body = hasBody ? await req.arrayBuffer() : null;
  if (body && body.byteLength > maxBytes) {
    return fail(413, ErrorCode.VALIDATION_FAILED, 'Request too large');
  }

  const headers = new Headers(upstreamHeaders(req.headers));
  for (const name of REQUEST_HEADERS) {
    const value = req.headers.get(name);
    if (value) headers.set(name, value);
  }
  const access = req.cookies.get(ACCESS_COOKIE)?.value;
  if (access) headers.set('authorization', `Bearer ${access}`);
  const refresh = req.cookies.get(REFRESH_COOKIE)?.value;
  if (refresh && (path === REFRESH_PATH || path === LOGOUT_PATH)) {
    headers.set('cookie', `${REFRESH_COOKIE}=${refresh}`);
  }

  let upstream: Response | null = null;
  try {
    upstream = await fetch(`${apiUrl()}${path}${req.nextUrl.search}`, {
      method: req.method,
      headers,
      body: body?.byteLength ? body : undefined,
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(SLOW_PATH.test(path) ? 125_000 : 30_000),
    });
  } catch {
    // Answered below.
  }

  const res = upstream
    ? new NextResponse([204, 304].includes(upstream.status) ? null : upstream.body, {
        status: upstream.status,
      })
    : fail(503, ErrorCode.SERVICE_UNAVAILABLE, 'API unreachable');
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

export { handle as DELETE, handle as GET, handle as PATCH, handle as POST, handle as PUT };
