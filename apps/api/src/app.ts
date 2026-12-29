import { merchantDiscountRoutes } from './modules/discounts/routes.js';
import { adRoutes, merchantAdRoutes } from './modules/ads/routes.js';
import { randomUUID } from 'node:crypto';
import { Headers } from '@ebalangay/shared';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Db } from './db.js';
import type { Env } from './env.js';
import { type Ai, createAi } from './lib/ai.js';
import { createSmsSender, type SmsSender } from './lib/sms.js';
import { createStorage, DEV_UPLOADS_PATH, MemoryStorage, type Storage } from './lib/storage.js';
import { devUploadRoutes } from './modules/dev-uploads.js';
import { followerPushRoutes } from './modules/follower-pushes/routes.js';
import { serializerCompiler, validatorCompiler } from './lib/zod-provider.js';
import { adminRoutes } from './modules/admin/routes.js';
import { authRoutes } from './modules/auth/routes.js';
import { waitlistRoutes } from './modules/waitlist/routes.js';
import { searchRoutes } from './modules/browse/search.js';
import { browseStoreRoutes } from './modules/browse/stores.js';
import { flashSaleRoutes, merchantFlashSaleRoutes } from './modules/flash-sales/routes.js';
import { healthRoutes } from './modules/health/routes.js';
import { catalogRoutes } from './modules/catalog/routes.js';
import { groupCartRoutes } from './modules/carts/group.js';
import { cartRoutes } from './modules/carts/routes.js';
import { merchantRoutes } from './modules/merchants/routes.js';
import { meStoreRoutes, storeRoutes } from './modules/stores/routes.js';
import {
  feedRoutes,
  merchantStoryRoutes,
  storeStoryRoutes,
  storyRoutes,
} from './modules/stories/routes.js';
import { meRoutes } from './modules/users/routes.js';
import { notificationRoutes } from './modules/notifications/routes.js';
import { orderChatRoutes } from './modules/orders/chat.js';
import { merchantOrderRoutes } from './modules/orders/merchant-routes.js';
import { riderOrderRoutes } from './modules/orders/rider-routes.js';
import { riderOfferRoutes } from './modules/riders/offer-routes.js';
import { riderPayoutRoutes } from './modules/payouts/rider-routes.js';
import { riderCodRoutes } from './modules/riders/cod-routes.js';
import { riderJobRoutes } from './modules/riders/job-routes.js';
import { riderSafetyRoutes } from './modules/riders/safety-routes.js';
import { riderStatusRoutes } from './modules/riders/status-routes.js';
import {
  orderTrackingLinkRoutes,
  publicTrackingRoutes,
  riderLocationRoutes,
} from './modules/tracking/routes.js';
import { orderRoutes } from './modules/orders/routes.js';
import {
  merchantReviewRoutes,
  reviewRoutes,
  riderReviewRoutes,
  storeReviewRoutes,
} from './modules/reviews/routes.js';
import { merchantSettlementRoutes } from './modules/settlements/merchant-routes.js';
import { merchantAnalyticsRoutes } from './modules/analytics/routes.js';
import { supportRoutes } from './modules/support/routes.js';
import {
  customerReferralRoutes,
  merchantReferralRoutes,
  riderReferralRoutes,
} from './modules/referrals/routes.js';
import { merchantVoucherRoutes, voucherRoutes } from './modules/vouchers/routes.js';
import { walletRoutes } from './modules/wallet/routes.js';
import { registerAppVersionCheck } from './plugins/app-version.js';
import { authPlugin } from './plugins/auth.js';
import { BULL_BOARD_PATH, bullBoardPlugin } from './plugins/bull-board.js';
import { registerErrorHandling } from './plugins/errors.js';
import { infraPlugin } from './plugins/infra.js';
import { rateLimitPlugin } from './plugins/rate-limit.js';
import { securityPlugin } from './plugins/security.js';
import { registerWebProxyIp } from './plugins/web-proxy.js';
import { swaggerPlugin } from './plugins/swagger.js';
import type { RedisClient } from './redis.js';
import type { Queues } from './workers/queues.js';

export { API_VERSION } from './version.js';

export interface AppDeps {
  env: Env;
  db: Db;
  redis: RedisClient;
  /** Defaults to the driver selected by SMS_DRIVER. Tests pass a MemorySms. */
  sms?: SmsSender;
  /** Defaults to the driver selected by STORAGE_DRIVER. Tests pass a MemoryStorage. */
  storage?: Storage;
  /** Defaults to Claude when ANTHROPIC_API_KEY is set; null switches AI features off. */
  ai?: Ai | null;
  /** BullMQ queues; when given, Bull Board is mounted at /v1/admin/queues. */
  queues?: Queues;
}

/** Never log secrets: tokens, OTP codes, passwords, TOTP codes, card data. */
const REDACT = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  '*.password',
  '*.newPassword',
  '*.code',
  '*.otp',
  '*.totpCode',
  '*.accessToken',
  '*.refreshToken',
  '*.token',
  '*.cardNumber',
  '*.accountNumber',
  '*.cvc',
];

export async function buildApp({
  env,
  db,
  redis,
  sms,
  storage,
  ai,
  queues,
}: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: env.LOG_LEVEL,
      redact: { paths: REDACT, censor: '[redacted]' },
      ...(env.NODE_ENV === 'development' ? { transport: { target: 'pino-pretty' } } : {}),
    },
    genReqId: (req) => {
      const incoming = req.headers[Headers.REQUEST_ID];
      return typeof incoming === 'string' && /^[\w-]{8,64}$/.test(incoming)
        ? incoming
        : randomUUID();
    },
    requestIdHeader: false,
    bodyLimit: 1_048_576,
    // Trust only the first TRUST_PROXY_HOPS hops (i = 0 is the socket peer).
    trustProxy: (_addr: string, i: number) => i < env.TRUST_PROXY_HOPS,
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.addHook('onSend', async (req, reply) => {
    void reply.header(Headers.REQUEST_ID, req.id);
  });

  registerErrorHandling(app);
  await app.register(infraPlugin, {
    env,
    db,
    redis,
    sms: sms ?? createSmsSender(env),
    storage: storage ?? createStorage(env),
    ai: ai === undefined ? createAi(env) : ai,
  });
  registerWebProxyIp(app, env.WEB_PROXY_SECRET);
  await app.register(securityPlugin);
  await app.register(authPlugin);
  await app.register(rateLimitPlugin);
  await app.register(swaggerPlugin);
  registerAppVersionCheck(app, env.MIN_APP_VERSION);

  await app.register(healthRoutes);
  await app.register(authRoutes, { prefix: '/v1/auth' });
  await app.register(waitlistRoutes, { prefix: '/v1/waitlist' });
  if (env.API_MODE === 'waitlist') return app;
  await app.register(meRoutes, { prefix: '/v1/me' });
  await app.register(meStoreRoutes, { prefix: '/v1/me' });
  await app.register(notificationRoutes, { prefix: '/v1/me/notifications' });
  await app.register(walletRoutes, { prefix: '/v1/me/wallet' });
  await app.register(merchantRoutes, { prefix: '/v1/merchants' });
  await app.register(catalogRoutes, { prefix: '/v1/merchants' });
  await app.register(storeRoutes, { prefix: '/v1/stores' });
  await app.register(browseStoreRoutes, { prefix: '/v1/stores' });
  await app.register(storeReviewRoutes, { prefix: '/v1/stores' });
  await app.register(supportRoutes, { prefix: '/v1/support' });
  await app.register(reviewRoutes, { prefix: '/v1/reviews' });
  await app.register(storyRoutes, { prefix: '/v1/stories' });
  await app.register(storeStoryRoutes, { prefix: '/v1/stores' });
  await app.register(feedRoutes, { prefix: '/v1/me' });
  await app.register(merchantStoryRoutes, { prefix: '/v1/merchants' });
  await app.register(followerPushRoutes, { prefix: '/v1/merchants' });
  await app.register(searchRoutes, { prefix: '/v1/search' });
  await app.register(cartRoutes, { prefix: '/v1/carts' });
  await app.register(groupCartRoutes, { prefix: '/v1/group-carts' });
  await app.register(orderRoutes, { prefix: '/v1/orders' });
  await app.register(orderChatRoutes, { prefix: '/v1/orders' });
  await app.register(merchantOrderRoutes, { prefix: '/v1/merchants' });
  await app.register(merchantReviewRoutes, { prefix: '/v1/merchants' });
  await app.register(merchantSettlementRoutes, { prefix: '/v1/merchants' });
  await app.register(merchantAnalyticsRoutes, { prefix: '/v1/merchants' });
  await app.register(customerReferralRoutes, { prefix: '/v1/me' });
  await app.register(riderReferralRoutes, { prefix: '/v1/rider' });
  await app.register(merchantReferralRoutes, { prefix: '/v1/merchants' });
  await app.register(flashSaleRoutes, { prefix: '/v1/flash-sales' });
  await app.register(merchantFlashSaleRoutes, { prefix: '/v1/merchants' });
  await app.register(merchantDiscountRoutes, { prefix: '/v1/merchants' });
  await app.register(merchantAdRoutes, { prefix: '/v1/merchants' });
  await app.register(adRoutes, { prefix: '/v1/ads' });
  await app.register(voucherRoutes, { prefix: '/v1/vouchers' });
  await app.register(merchantVoucherRoutes, { prefix: '/v1/merchants' });
  await app.register(riderOrderRoutes, { prefix: '/v1/rider/orders' });
  await app.register(riderOfferRoutes, { prefix: '/v1/rider/offers' });
  await app.register(riderStatusRoutes, { prefix: '/v1/rider/status' });
  await app.register(riderJobRoutes, { prefix: '/v1/rider/deliveries' });
  await app.register(riderCodRoutes, { prefix: '/v1/rider/cod' });
  await app.register(riderPayoutRoutes, { prefix: '/v1/rider' });
  await app.register(riderReviewRoutes, { prefix: '/v1/rider/reviews' });
  await app.register(riderSafetyRoutes, { prefix: '/v1/rider' });
  await app.register(riderLocationRoutes, { prefix: '/v1/rider/location' });
  await app.register(orderTrackingLinkRoutes, { prefix: '/v1/orders' });
  await app.register(publicTrackingRoutes, { prefix: '/v1/track' });
  await app.register(adminRoutes, { prefix: '/v1/admin' });
  if (app.storage instanceof MemoryStorage && app.storage.uploadBase && !env.isProduction) {
    await app.register(devUploadRoutes, { prefix: DEV_UPLOADS_PATH, storage: app.storage });
  }
  if (queues) await app.register(bullBoardPlugin, { prefix: BULL_BOARD_PATH, queues });

  return app;
}
