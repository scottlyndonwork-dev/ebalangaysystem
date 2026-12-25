import { randomInt } from 'node:crypto';
import { verifyOtpResponseSchema } from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';
import type { Server as IoServer } from 'socket.io';
import request from 'supertest';
import { buildApp } from '../src/app.js';
import { createDb, type Db } from '../src/db.js';
import { type Env, type EnvInput, loadEnv } from '../src/env.js';
import type { Ai } from '../src/lib/ai.js';
import { MemorySms } from '../src/lib/sms.js';
import { MemoryStorage } from '../src/lib/storage.js';
import { attachRealtime } from '../src/plugins/socket.js';
import { createRedis, type RedisClient } from '../src/redis.js';
import type { Queues } from '../src/workers/queues.js';

/** Fixed, non-secret values so tests and CI need no real secrets. */
const TEST_SECRETS = {
  JWT_ACCESS_SECRET: 'test-jwt-secret-0123456789abcdef0123456789',
  OTP_PEPPER: 'test-otp-pepper-0123456789abcdef0123456789',
  COOKIE_SECRET: 'test-cookie-secret-0123456789abcdef01234567',
  DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
};

export function testEnv(overrides: EnvInput = {}): Env {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL is not set (see apps/api/.env.example)');
  return loadEnv({
    ...TEST_SECRETS,
    ...process.env,
    NODE_ENV: 'test',
    SMS_DRIVER: 'console',
    DATABASE_URL: url,
    REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/1',
    LOG_LEVEL: 'silent',
    // Never from a local .env: tests that need them pass them.
    SMS_DAILY_CAP: '',
    TURNSTILE_SECRET_KEY: '',
    ...overrides,
  });
}

export async function buildTestApp(
  opts: {
    db?: Db;
    redis?: RedisClient;
    env?: EnvInput;
    realtime?: boolean;
    queues?: Queues;
    uploadBase?: string;
    /** Off unless given: tests never call the real one. */
    ai?: Ai;
  } = {},
): Promise<{
  app: FastifyInstance;
  /** Socket.IO server, only with `realtime: true`. */
  io: IoServer | null;
  sms: MemorySms;
  storage: MemoryStorage;
  close: () => Promise<void>;
}> {
  const env = testEnv(opts.env);
  const db = opts.db ?? createDb(env.DATABASE_URL);
  const redis = opts.redis ?? createRedis(env.REDIS_URL);
  if (!opts.redis) {
    await redis.connect();
    // Requests without their own IP share one per-minute budget; don't inherit the last file's use.
    const used = await redis.keys('eb:rl:*127.0.0.1*');
    if (used.length) await redis.del(used);
  }
  const sms = new MemorySms();
  const storage = new MemoryStorage(undefined, opts.uploadBase);
  const app = await buildApp({
    env,
    db,
    redis,
    sms,
    storage,
    ai: opts.ai ?? null,
    queues: opts.queues,
  });
  const io = opts.realtime ? attachRealtime(app) : null;
  await app.ready();
  return {
    app,
    io,
    sms,
    storage,
    close: async () => {
      await app.close();
      if (!opts.db) await db.$disconnect();
      if (!opts.redis) await redis.quit();
    },
  };
}

let nextPhone = randomInt(0, 1_000_000_000);
/**
 * A +639 number no other test uses. Each test file counts up from a random start: earlier runs leave
 * their people in the test database, and a fresh random number per call would meet one sooner.
 */
export function randomPhone(): string {
  nextPhone = (nextPhone + 1) % 1_000_000_000;
  return `+639${String(nextPhone).padStart(9, '0')}`;
}

/** Unique client IP (sent as X-Forwarded-For) so per-IP limits don't leak between tests. */
export function randomIp(): string {
  const r = () => randomInt(1, 255);
  return `100.${r()}.${r()}.${r()}`;
}

type TestCtx = Awaited<ReturnType<typeof buildTestApp>>;

/** Makes earlier OTP requests for `phone` look `ms` older (skips cooldowns/windows). */
export async function ageOtps(ctx: TestCtx, phone: string, ms: number): Promise<void> {
  await ctx.app.db.$executeRaw`
    UPDATE otp_requests SET created_at = created_at - make_interval(secs => ${ms / 1000})
    WHERE phone = ${phone}`;
}

/** Full OTP flow through the API; returns tokens and user. */
export async function signInWithOtp(
  ctx: TestCtx,
  phone: string,
  platform = 'customer',
  deviceId?: string,
) {
  await ageOtps(ctx, phone, 61_000);
  await request(ctx.app.server)
    .post('/v1/auth/otp/request')
    .set('x-forwarded-for', randomIp())
    .send({ phone })
    .expect(200);
  const code = codeFor(ctx, phone);
  const res = await request(ctx.app.server)
    .post('/v1/auth/otp/verify')
    .set('x-forwarded-for', randomIp())
    .send({ phone, code, platform, deviceId })
    .expect(200);
  return verifyOtpResponseSchema.parse(res.body);
}

/** The last OTP texted to `phone` (MemorySms). */
export function codeFor(ctx: TestCtx, phone: string): string {
  const code = ctx.sms.lastCodeFor(phone);
  if (!code) throw new Error(`no OTP captured for ${phone}`);
  return code;
}
