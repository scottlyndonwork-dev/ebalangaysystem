// Runs the dispatch simulation against the TEST database and prints a summary.
// Usage: pnpm --filter @ebalangay/api sim:dispatch [--riders 20] [--orders 50] [--seed 1]
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { createDb } from '../src/db.js';
import { MemoryStorage } from '../src/lib/storage.js';
import { runDispatchSimulation } from '../src/modules/dispatch/simulation.js';
import { createRedis } from '../src/redis.js';

const envFile = resolve(import.meta.dirname, '../.env.test');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const url = process.env.TEST_DATABASE_URL;
if (!url) {
  console.error('TEST_DATABASE_URL is not set (see apps/api/.env.example).');
  process.exit(1);
}
const dbName = new URL(url).pathname.replace(/^\//, '');
if (dbName !== 'ebalangay_test') {
  console.error(`Refusing to simulate on "${dbName}": sim:dispatch only targets ebalangay_test.`);
  process.exit(1);
}

const { values } = parseArgs({
  options: {
    riders: { type: 'string', default: '20' },
    orders: { type: 'string', default: '50' },
    seed: { type: 'string', default: '1' },
  },
});
const num = (v: string, name: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) {
    console.error(`--${name} must be a positive integer`);
    process.exit(1);
  }
  return n;
};

const db = createDb(url);
const redis = createRedis(process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/1');
await redis.connect();
try {
  const started = Date.now();
  const summary = await runDispatchSimulation(
    {
      db,
      redis,
      storage: new MemoryStorage(),
      // Delivery codes only live for this run.
      encryptionKey: process.env.DATA_ENCRYPTION_KEY ?? randomBytes(32).toString('base64'),
      log: { info: (obj) => console.log('…', JSON.stringify(obj)) },
    },
    {
      riders: num(values.riders, 'riders'),
      orders: num(values.orders, 'orders'),
      seed: num(values.seed, 'seed'),
    },
  );
  console.log(JSON.stringify(summary, null, 2));
  console.log(`Wall time ${((Date.now() - started) / 1000).toFixed(1)}s`);
  const ok =
    summary.unfinished.length === 0 &&
    summary.attemptGaps === 0 &&
    summary.maxConcurrentSeen <= summary.maxConcurrentAllowed;
  console.log(ok ? 'PASS' : 'FAIL');
  process.exitCode = ok ? 0 : 1;
} finally {
  await db.$disconnect();
  await redis.quit();
}
