import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runDispatchSimulation, type SimSummary } from '../src/modules/dispatch/simulation.js';
import { buildTestApp } from './helpers.js';

let ctx: Awaited<ReturnType<typeof buildTestApp>>;
let summary: SimSummary;

beforeAll(async () => {
  ctx = await buildTestApp();
  summary = await runDispatchSimulation(
    {
      db: ctx.app.db,
      redis: ctx.app.redis,
      storage: ctx.storage,
      encryptionKey: ctx.app.env.DATA_ENCRYPTION_KEY,
    },
    { riders: 20, orders: 50, seed: 2026 },
  );
}, 600_000);

afterAll(async () => {
  await ctx.close();
});

describe('dispatch simulation: 20 riders, 50 orders', () => {
  it('places every order', () => {
    expect(summary.orders).toBe(50);
  });

  it('delivers or escalates every order', () => {
    expect(summary.unfinished).toEqual([]);
    expect(summary.delivered + summary.escalatedOpen).toBe(50);
    expect(summary.delivered).toBeGreaterThan(0);
  });

  it('forms at least one batch', () => {
    expect(summary.batchedDeliveries).toBeGreaterThanOrEqual(1);
  });

  it('never puts a rider over the concurrency cap', () => {
    expect(summary.maxConcurrentSeen).toBeGreaterThan(0);
    expect(summary.maxConcurrentSeen).toBeLessThanOrEqual(summary.maxConcurrentAllowed);
  });

  it('logs every attempt', () => {
    expect(summary.offers.total).toBeGreaterThan(0);
    expect(summary.attempts).toBeGreaterThanOrEqual(summary.offers.total);
    expect(summary.attemptGaps).toBe(0);
  });

  it('exercises accept, decline and ignore', () => {
    expect(summary.offers.accepted).toBeGreaterThan(0);
    expect(summary.offers.declined).toBeGreaterThan(0);
    expect(summary.offers.expired).toBeGreaterThan(0);
  });
});
