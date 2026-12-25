import 'server-only';
import { createApiClient, isApiClientError } from '@ebalangay/api-client/core';
import { cookies, headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import { ACCESS_COOKIE } from '@ebalangay/api-client/server';
import { APP_PLATFORM, apiUrl, upstreamHeaders } from './upstream';

/** API client for server components, acting as the signed-in visitor. proxy.ts renews tokens. */
export const serverApi = cache(async () => {
  const [jar, incoming] = await Promise.all([cookies(), headers()]);
  const extra = upstreamHeaders(incoming);
  return createApiClient({
    baseUrl: apiUrl(),
    platform: APP_PLATFORM,
    getToken: () => jar.get(ACCESS_COOKIE)?.value ?? null,
    refreshToken: async () => null,
    timeoutMs: 10_000,
    fetch: (url, init) =>
      fetch(url, {
        ...init,
        cache: 'no-store',
        headers: { ...(init?.headers as Record<string, string>), ...extra },
      }),
  });
});

type ServerApi = Awaited<ReturnType<typeof serverApi>>;

/** Loads page data: signed out → login, no access or missing → not-found page. */
export async function load<T>(fn: (api: ServerApi) => Promise<T>): Promise<T> {
  try {
    return await fn(await serverApi());
  } catch (err) {
    if (isApiClientError(err)) {
      if (err.status === 401) redirect('/login');
      if (err.status === 403 || err.status === 404) notFound();
    }
    throw err;
  }
}

export const getMe = cache(() => load((api) => api.auth.me()));
export const getMyMerchants = cache(() => load((api) => api.me.merchants().then((r) => r.items)));
