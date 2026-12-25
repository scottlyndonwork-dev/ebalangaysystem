import { createHmac, randomBytes } from 'node:crypto';
import { safeEqual } from '../../lib/crypto.js';

/**
 * Ad token: base64url(JSON claims) + "." + truncated HMAC. Issued with each served ad and sent
 * back with views and taps, so the server knows the ad was really shown, where, and when. The key
 * is derived from the JWT secret with its own label.
 */
export interface AdClaims {
  /** Campaign id. */
  c: string;
  /** Zone the customer was in. */
  z: string;
  /** Their barangay, if the app sent one. */
  b: string | null;
  /** Issued at, unix seconds. */
  t: number;
  /** Nonce: one view per served ad. */
  n: string;
}

/** Views and taps on an ad served longer ago than this are ignored. */
export const AD_TOKEN_TTL_MS = 3 * 3600_000;
const MAC_BYTES = 16;

const keyFor = (secret: string) => createHmac('sha256', secret).update('ad-token:v1').digest();

const mac = (secret: string, body: string) =>
  createHmac('sha256', keyFor(secret))
    .update(body)
    .digest()
    .subarray(0, MAC_BYTES)
    .toString('base64url');

export function signAdToken(
  secret: string,
  a: { campaignId: string; zoneId: string; barangay: string | null; now?: Date },
): string {
  const claims: AdClaims = {
    c: a.campaignId,
    z: a.zoneId,
    b: a.barangay,
    t: Math.floor((a.now ?? new Date()).getTime() / 1000),
    n: randomBytes(9).toString('base64url'),
  };
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
  return `${body}.${mac(secret, body)}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The claims, or null for a forged, malformed or expired token. */
export function verifyAdToken(secret: string, token: string, now = new Date()): AdClaims | null {
  const [body, sig, extra] = token.split('.');
  if (!body || !sig || extra !== undefined || !safeEqual(sig, mac(secret, body))) return null;
  let c: Partial<AdClaims>;
  try {
    c = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Partial<AdClaims>;
  } catch {
    return null;
  }
  if (
    typeof c.c !== 'string' ||
    !UUID.test(c.c) ||
    typeof c.z !== 'string' ||
    !UUID.test(c.z) ||
    (c.b !== null && typeof c.b !== 'string') ||
    typeof c.t !== 'number' ||
    typeof c.n !== 'string'
  ) {
    return null;
  }
  const age = now.getTime() - c.t * 1000;
  if (age < -60_000 || age > AD_TOKEN_TTL_MS) return null;
  return c as AdClaims;
}
