import rateLimit from '@fastify/rate-limit';
import { ErrorCode } from '@ebalangay/shared';
import type { FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { AppError } from '../lib/errors.js';
import { sessionUserId } from './auth.js';

const byIp = (req: FastifyRequest) => req.ip;

/** People on one shop Wi-Fi or mobile network share an address, so each session has its own count. */
const byUserOrIp = (req: FastifyRequest) => {
  const userId = sessionUserId(req);
  return userId ? `user:${userId}` : req.ip;
};

/** Per-route overrides, e.g. `config: { rateLimit: RATE_LIMITS.auth }`. */
export const RATE_LIMITS = {
  /** /v1/auth/*: per IP. OTP sends have their own per-phone/IP limits in the auth service. */
  auth: { max: 10, timeWindow: '1 minute', keyGenerator: byIp },
  /** Login with password / TOTP, per IP: slow down credential stuffing. */
  credentials: { max: 5, timeWindow: '1 minute', keyGenerator: byIp },
  /**
   * /v1/waitlist/*: per IP but looser, since many phones share one mobile network address. Codes
   * keep their own per-number limits and 5 tries each.
   */
  waitlist: { max: 30, timeWindow: '1 minute', keyGenerator: byIp },
  /** Signed-in waitlist calls (details, answers): per session, an answer can come every few seconds. */
  /** Anonymous funnel events: a visit sends a dozen or so, many visitors may share one address. */
  waitlistEvents: { max: 240, timeWindow: '1 minute', keyGenerator: byIp },
  waitlistSession: { max: 120, timeWindow: '1 minute', keyGenerator: byUserOrIp },
} as const;

/** Redis-backed so limits hold across API instances. Fails open if Redis is unavailable. */
export const rateLimitPlugin = fp(
  async (app) => {
    if (!app.env.RATE_LIMIT_ENABLED) return;
    await app.register(rateLimit, {
      global: true,
      max: 300,
      timeWindow: '1 minute',
      redis: app.redis,
      nameSpace: 'eb:rl:',
      skipOnError: true,
      keyGenerator: byUserOrIp,
      errorResponseBuilder: (_req, ctx) =>
        new AppError(ErrorCode.RATE_LIMITED, 'Too many requests', {
          retryAfterSeconds: Math.ceil(ctx.ttl / 1000),
        }),
    });
  },
  { name: 'rate-limit', dependencies: ['infra', 'auth'] },
);
