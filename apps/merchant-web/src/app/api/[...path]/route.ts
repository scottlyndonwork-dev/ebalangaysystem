import { isSameSiteCall, proxyError, proxyToApi } from '@ebalangay/api-client/server';
import { ErrorCode } from '@ebalangay/shared';
import type { NextRequest } from 'next/server';
import { APP_PLATFORM } from '@/lib/upstream';

/** Browser → here → API. Tokens stay in httpOnly cookies and never reach page scripts. */

/** Documents and store images upload straight to storage; only these files pass through here. */
const MAX_BODY_BYTES = 1024 * 1024;
const FILE_PATH = /^\/v1\/merchants\/[^/]+\/(products\/[^/]+\/images|catalog\/import)$/;
/** The hosting refuses bodies over 4.5 MB. */
const MAX_FILE_BODY_BYTES = 4 * 1024 * 1024;
/** A large CSV import is written in one go and can take a while. */
const SLOW_PATH = /^\/v1\/merchants\/[^/]+\/catalog\/import$/;
export const maxDuration = 130;

async function handle(req: NextRequest): Promise<Response> {
  const path = req.nextUrl.pathname.slice('/api'.length);
  if (!/^\/v1\/(?!admin(\/|$)|webhooks(\/|$))/.test(path) || /%2f|%5c|%2e/i.test(path)) {
    return proxyError(404, ErrorCode.NOT_FOUND, 'Not found');
  }
  if (!isSameSiteCall(req, APP_PLATFORM)) {
    return proxyError(403, ErrorCode.FORBIDDEN, 'Cross-site request refused');
  }

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const maxBytes = FILE_PATH.test(path) ? MAX_FILE_BODY_BYTES : MAX_BODY_BYTES;
  if (Number(req.headers.get('content-length') ?? 0) > maxBytes) {
    return proxyError(413, ErrorCode.VALIDATION_FAILED, 'Request too large');
  }
  const body = hasBody ? await req.arrayBuffer() : null;
  if (body && body.byteLength > maxBytes) {
    return proxyError(413, ErrorCode.VALIDATION_FAILED, 'Request too large');
  }

  return proxyToApi(req, {
    appPlatform: APP_PLATFORM,
    path,
    search: req.nextUrl.search,
    body,
    timeoutMs: SLOW_PATH.test(path) ? 125_000 : 30_000,
  });
}

export { handle as DELETE, handle as GET, handle as PATCH, handle as POST, handle as PUT };
