import { isApiClientError, NETWORK_ERROR } from '@ebalangay/api-client/core';
import { fill, type WaitlistResources } from '@ebalangay/i18n/waitlist';

const detail = (err: unknown, key: string): unknown =>
  isApiClientError(err) && err.details && typeof err.details === 'object'
    ? (err.details as Record<string, unknown>)[key]
    : undefined;

export const isOffline = (err: unknown) =>
  (typeof navigator !== 'undefined' && !navigator.onLine) ||
  (isApiClientError(err) && err.code === NETWORK_ERROR);

/** Seconds until a new code may be sent, when the API refused for that reason. */
export const resendWait = (err: unknown): number | null =>
  detail(err, 'reason') === 'resend_wait' ? Number(detail(err, 'retryAfterSeconds')) || 60 : null;

/** The brief's wording for each failure; anything unexpected is "something went wrong". */
export function errorMessage(t: WaitlistResources, err: unknown): string {
  const m = t.join.messages;
  if (isOffline(err)) return m.offline;
  if (!isApiClientError(err)) return m.serverError;
  switch (err.code) {
    case 'OTP_INVALID':
      return m.wrongCode;
    case 'OTP_EXPIRED':
      return m.codeExpired;
    case 'RATE_LIMITED': {
      const seconds = Number(detail(err, 'retryAfterSeconds')) || 15 * 60;
      return fill(m.tooManyCodes, { minutes: Math.max(1, Math.ceil(seconds / 60)) });
    }
    case 'CONFLICT':
      return t.join.details.emailTaken;
    default:
      return m.serverError;
  }
}
