import * as Sentry from '@sentry/node';
import type { FastifyBaseLogger } from 'fastify';
import type { RedisClient } from '../redis.js';

/** Day in Manila (YYYY-MM-DD): the cap resets at local midnight. */
export const manilaDay = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(now);

const ALERT_AT = 0.8;
const KEY_TTL_SECONDS = 2 * 86_400;

/**
 * Takes one slot from today's SMS budget (SMS_DAILY_CAP). False once the cap is reached; the
 * caller then sends nothing. Alerts once at 80% and once at the cap, through Sentry and the log.
 * No cap configured: always true.
 */
export async function takeSmsSlot(
  redis: RedisClient,
  cap: number | undefined,
  log: FastifyBaseLogger,
  now = new Date(),
): Promise<boolean> {
  if (!cap) return true;
  const day = manilaDay(now);
  const key = `sms:sent:${day}`;
  const sent = await redis.incr(key);
  if (sent === 1) await redis.expire(key, KEY_TTL_SECONDS);

  const alert = async (level: 'warning' | 'error', kind: string, message: string) => {
    if (await redis.set(`sms:alert:${kind}:${day}`, '1', 'EX', KEY_TTL_SECONDS, 'NX')) {
      log[level === 'error' ? 'error' : 'warn']({ sent, cap, day }, message);
      Sentry.captureMessage(message, { level, extra: { sent, cap, day } });
    }
  };
  if (sent > cap) {
    await alert('error', 'cap', 'Daily SMS cap reached: codes are not being sent');
    return false;
  }
  if (sent >= Math.ceil(cap * ALERT_AT)) {
    await alert('warning', 'near', 'Daily SMS use passed 80% of the cap');
  }
  return true;
}
