import { isIP } from 'node:net';
import { Headers as H } from '@ebalangay/shared';

/** Calls from this server to the API. Never import from client components. */

export const APP_PLATFORM = 'merchant-web';
export const isProduction = process.env.NODE_ENV === 'production';

export function apiUrl(): string {
  const url = process.env.API_URL;
  if (url) return url.replace(/\/+$/, '');
  if (isProduction) throw new Error('API_URL is required in production');
  return 'http://localhost:4000';
}

/** Address browsers open live updates on; null = no live updates, pages keep polling. */
export function socketUrl(): string | null {
  return process.env.SOCKET_URL || (isProduction ? null : apiUrl());
}

/** Vercel overwrites both headers, so visitors can't choose their own address. */
function visitorIp(incoming: Headers): string | null {
  const ip =
    incoming.get('x-real-ip') ?? incoming.get('x-forwarded-for')?.split(',')[0]?.trim() ?? '';
  return isIP(ip) ? ip : null;
}

/** Headers that identify this app and, with the shared secret, the visitor's IP. */
export function upstreamHeaders(incoming: Headers): Record<string, string> {
  const secret = process.env.WEB_PROXY_SECRET;
  if (!secret && isProduction) throw new Error('WEB_PROXY_SECRET is required in production');
  const ip = visitorIp(incoming);
  const userAgent = incoming.get('user-agent');
  return {
    [H.APP_PLATFORM]: APP_PLATFORM,
    ...(userAgent ? { 'user-agent': userAgent } : {}),
    ...(secret && ip ? { [H.WEB_PROXY_SECRET]: secret, [H.WEB_CLIENT_IP]: ip } : {}),
  };
}
