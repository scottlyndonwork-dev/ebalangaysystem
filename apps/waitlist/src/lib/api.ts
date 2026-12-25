import { createApiClient } from '@ebalangay/api-client/core';
import { AppPlatform } from '@ebalangay/shared';

export const APP_PLATFORM = AppPlatform.WAITLIST;

/**
 * Browser calls go to this site's own /api route, which holds the session cookies. Page
 * scripts never see a token.
 */
export const api = createApiClient({
  baseUrl: '/api',
  getToken: () => null,
  platform: APP_PLATFORM,
  credentials: 'same-origin',
  timeoutMs: 20_000,
  refreshToken: async () => {
    const res = await fetch('/api/v1/auth/refresh', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-app-platform': APP_PLATFORM },
      body: '{}',
      credentials: 'same-origin',
    });
    return res.ok ? '' : null;
  },
});
