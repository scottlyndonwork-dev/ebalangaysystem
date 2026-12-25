import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { manilaDay, takeSmsSlot } from '../src/lib/sms-cap.js';
import { verifyTurnstile } from '../src/lib/turnstile.js';
import { createRedis, type RedisClient } from '../src/redis.js';
import { testEnv } from './helpers.js';

// A day no other test uses, so the counter starts at zero.
const DAY = new Date('2099-03-01T04:00:00Z');
let redis: RedisClient;
const log = { warn: vi.fn(), error: vi.fn() } as never;

beforeAll(async () => {
  redis = createRedis(testEnv().REDIS_URL);
  await redis.connect();
  const day = manilaDay(DAY);
  await redis.del(`sms:sent:${day}`, `sms:alert:cap:${day}`, `sms:alert:near:${day}`);
});
afterAll(() => redis.quit());

describe('daily SMS cap', () => {
  it('counts per Manila day', () => {
    expect(manilaDay(new Date('2026-12-25T16:30:00Z'))).toBe('2026-12-26');
  });

  it('stops at the cap and alerts once at 80% and once at the cap', async () => {
    const results = [];
    for (let i = 0; i < 7; i++) results.push(await takeSmsSlot(redis, 5, log, DAY));
    expect(results).toEqual([true, true, true, true, true, false, false]);
    const { warn, error } = log as unknown as {
      warn: ReturnType<typeof vi.fn>;
      error: ReturnType<typeof vi.fn>;
    };
    expect(warn).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('is off without a cap', async () => {
    expect(await takeSmsSlot(redis, undefined, log, DAY)).toBe(true);
  });
});

describe('Turnstile check', () => {
  const reply = (body: unknown, ok = true) =>
    (async () => ({ ok, json: async () => body })) as unknown as typeof fetch;

  it('passes only when Cloudflare says success', async () => {
    expect(await verifyTurnstile('s', 'tok', '1.2.3.4', reply({ success: true }))).toBe(true);
    expect(await verifyTurnstile('s', 'tok', '1.2.3.4', reply({ success: false }))).toBe(false);
    expect(await verifyTurnstile('s', 'tok', '1.2.3.4', reply({}, false))).toBe(false);
    expect(await verifyTurnstile('s', undefined, '1.2.3.4', reply({ success: true }))).toBe(false);
  });

  it('fails closed when Cloudflare cannot be reached', async () => {
    const down = (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    expect(await verifyTurnstile('s', 'tok', '1.2.3.4', down)).toBe(false);
  });
});
