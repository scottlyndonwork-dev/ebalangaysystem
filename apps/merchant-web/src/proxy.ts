import { type NextRequest, NextResponse } from 'next/server';
import {
  ACCESS_COOKIE,
  expiredSessionCookies,
  isAccessTokenFresh,
  parseSessionCookies,
  REFRESH_COOKIE,
  type SessionCookie,
  serializeSessionCookie,
} from '@ebalangay/api-client/server';
import { apiUrl, isProduction, upstreamHeaders } from '@/lib/upstream';

type Refresh = { ok: true; cookies: SessionCookie[] } | { ok: false; signedOut: boolean };

async function refresh(req: NextRequest, token: string): Promise<Refresh> {
  try {
    const res = await fetch(`${apiUrl()}/v1/auth/refresh`, {
      method: 'POST',
      headers: { ...upstreamHeaders(req.headers), cookie: `${REFRESH_COOKIE}=${token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    const cookies = parseSessionCookies(res.headers.getSetCookie());
    if (res.ok && cookies.length) return { ok: true, cookies };
    return { ok: false, signedOut: res.status === 401 };
  } catch {
    return { ok: false, signedOut: false };
  }
}

function withCookies(res: NextResponse, cookies: readonly SessionCookie[]): NextResponse {
  for (const c of cookies) {
    res.headers.append('set-cookie', serializeSessionCookie(c, isProduction));
  }
  return res;
}

/** Every page except /login needs a session; an expired one is renewed here before rendering. */
export async function proxy(req: NextRequest): Promise<NextResponse> {
  const { pathname, search } = req.nextUrl;
  const isLogin = pathname === '/login';
  if (isAccessTokenFresh(req.cookies.get(ACCESS_COOKIE)?.value)) return NextResponse.next();

  const refreshToken = req.cookies.get(REFRESH_COOKIE)?.value;
  const result: Refresh = refreshToken
    ? await refresh(req, refreshToken)
    : { ok: false, signedOut: true };

  if (result.ok) {
    // This render must already see the new tokens, not only the next request.
    for (const c of result.cookies) req.cookies.set(c.name, c.value);
    return withCookies(NextResponse.next({ request: { headers: req.headers } }), result.cookies);
  }

  const gone = result.signedOut && refreshToken ? expiredSessionCookies() : [];
  if (isLogin) return withCookies(NextResponse.next(), gone);
  // API unreachable: keep the session and let the page show its error state.
  if (!result.signedOut) return NextResponse.next();

  const login = new URL('/login', req.url);
  if (pathname !== '/') login.searchParams.set('next', pathname + search);
  return withCookies(NextResponse.redirect(login), gone);
}

export const config = {
  // /api answers 401 itself; files with an extension and Next internals are public.
  matcher: ['/((?!api/|_next/|.*\\.[a-z0-9]+$).*)'],
};
