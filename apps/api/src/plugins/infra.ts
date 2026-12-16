import fp from 'fastify-plugin';
import type { Server } from 'socket.io';
import type { Db } from '../db.js';
import type { Env } from '../env.js';
import type { Ai } from '../lib/ai.js';
import type { SmsSender } from '../lib/sms.js';
import type { Storage } from '../lib/storage.js';
import type { RedisClient } from '../redis.js';

declare module 'fastify' {
  interface FastifyInstance {
    env: Env;
    db: Db;
    redis: RedisClient;
    sms: SmsSender;
    storage: Storage;
    /** Null when AI features are switched off. */
    ai: Ai | null;
    /** Set by attachRealtime; null when this instance has no Socket.IO server (most tests). */
    realtime: { io: Server | null };
  }
}

/** Shared dependencies, available as app.db / app.redis / app.env / app.sms / app.storage in every module. */
export const infraPlugin = fp<{
  env: Env;
  db: Db;
  redis: RedisClient;
  sms: SmsSender;
  storage: Storage;
  ai: Ai | null;
}>(
  async (app, { env, db, redis, sms, storage, ai }) => {
    app.decorate('env', env);
    app.decorate('db', db);
    app.decorate('redis', redis);
    app.decorate('sms', sms);
    app.decorate('storage', storage);
    app.decorate('ai', ai);
    // A holder object, so attaching Socket.IO later is visible to already-registered plugins.
    app.decorate('realtime', { io: null });
  },
  { name: 'infra' },
);
