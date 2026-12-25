import { apiUrl, isProduction, upstreamHeaders as headersFor } from '@ebalangay/api-client/server';

/** Calls from this server to the API. Never import from client components. */

export { apiUrl, isProduction };
export const APP_PLATFORM = 'merchant-web';

/** Headers that identify this app and, with the shared secret, the visitor's IP. */
export const upstreamHeaders = (incoming: Headers) => headersFor(incoming, APP_PLATFORM);

/** Address browsers open live updates on; null = no live updates, pages keep polling. */
export function socketUrl(): string | null {
  return process.env.SOCKET_URL || (isProduction ? null : apiUrl());
}
