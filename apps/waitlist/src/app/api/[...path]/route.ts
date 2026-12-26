import {
  isSameSiteCall,
  LOGOUT_PATH,
  proxyError,
  proxyToApi,
  REFRESH_PATH,
} from '@ebalangay/api-client/server';
import { ErrorCode } from '@ebalangay/shared';
import type { NextRequest } from 'next/server';
import { APP_PLATFORM } from '@/lib/api';

/** Browser → here → API, for the waitlist routes and the session only. Tokens stay in cookies. */

const MAX_BODY_BYTES = 16 * 1024;
const ALLOWED = (path: string) =>
  /^\/v1\/waitlist\/[A-Za-z0-9/_-]+$/.test(path) || path === REFRESH_PATH || path === LOGOUT_PATH;

async function handle(req: NextRequest): Promise<Response> {
  const path = req.nextUrl.pathname.slice('/api'.length);
  if (!ALLOWED(path)) return proxyError(404, ErrorCode.NOT_FOUND, 'Not found');
  if (!isSameSiteCall(req, APP_PLATFORM)) {
    return proxyError(403, ErrorCode.FORBIDDEN, 'Cross-site request refused');
  }
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) {
    return proxyError(413, ErrorCode.VALIDATION_FAILED, 'Request too large');
  }
  const body = req.method === 'GET' || req.method === 'DELETE' ? null : await req.arrayBuffer();
  if (body && body.byteLength > MAX_BODY_BYTES) {
    return proxyError(413, ErrorCode.VALIDATION_FAILED, 'Request too large');
  }
  return proxyToApi(req, {
    appPlatform: APP_PLATFORM,
    path,
    search: req.nextUrl.search,
    body,
    timeoutMs: 20_000,
  });
}

export { handle as DELETE, handle as GET, handle as POST, handle as PUT };
