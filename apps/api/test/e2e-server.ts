/**
 * API for browser tests (apps/merchant-web/e2e): the real app on the TEST database, with SMS kept
 * in memory. A second, loopback-only port hands out codes and test set-up. Never used outside tests.
 */
import { createServer } from 'node:http';
import './setup.js';
import { DEV_UPLOADS_PATH } from '../src/lib/storage.js';
import { createSocketEmitter } from '../src/workers/emitter.js';
import { relayOutbox, type RelayDeps } from '../src/workers/outbox-relay.js';
import { buildTestApp, testEnv } from './helpers.js';

const PORT = Number(process.env.E2E_API_PORT ?? 4100);
const CONTROL_PORT = PORT + 1;

const dbName = new URL(testEnv().DATABASE_URL).pathname.slice(1);
if (!dbName.endsWith('_test')) throw new Error(`Refusing to run on database "${dbName}"`);

const { app, sms } = await buildTestApp({
  realtime: true,
  env: {
    WEB_PROXY_SECRET: process.env.E2E_WEB_PROXY_SECRET,
    CORS_ORIGINS: process.env.E2E_WEB_ORIGIN,
  },
  // Stands in for Claude: no real calls from tests.
  ai: {
    write: async ({ text }) => ({
      text: `Suggested for: ${text.replace(/\s+/g, ' ')}`,
      outcome: 'ok',
      model: 'e2e',
      inputTokens: 1,
      outputTokens: 1,
      costMicrosUsd: 1,
      durationMs: 1,
    }),
  },
  uploadBase: `http://127.0.0.1:${PORT}${DEV_UPLOADS_PATH}`,
});
await app.listen({ host: '127.0.0.1', port: PORT });

/** Live updates as the workers send them, without push messages. */
const noQueue = { add: async () => null } as unknown as RelayDeps['notifications'];
const emitter = createSocketEmitter(testEnv().REDIS_URL);
await app.db.outboxEvent.updateMany({
  where: { processedAt: null },
  data: { processedAt: new Date() },
});
const relay = () =>
  relayOutbox({
    db: app.db,
    emitter,
    notifications: noQueue,
    deadLetter: noQueue as unknown as RelayDeps['deadLetter'],
    log: app.log as RelayDeps['log'],
  })
    .catch((err: unknown) => console.error(err))
    .finally(() => setTimeout(() => void relay(), 300));
void relay();

/** Things only an admin or a background job could do, for tests that need them. */
const actions: Record<string, (q: URLSearchParams) => Promise<string | null | undefined>> = {
  '/sms': async (q) => sms.lastCodeFor(q.get('phone') ?? ''),
  '/activate': async (q) => {
    await app.db.merchant.update({ where: { id: q.get('id') ?? '' }, data: { status: 'active' } });
    return 'ok';
  },
  '/reject': async (q) => {
    const note = q.get('reason') ?? '';
    await app.db.merchant.update({
      where: { id: q.get('id') ?? '' },
      data: {
        status: 'rejected',
        applicationReviewNote: note,
        documents: {
          updateMany: { where: { type: 'bir' }, data: { status: 'rejected', notes: note } },
        },
      },
    });
    return 'ok';
  },
  '/tag': async (q) => {
    const slug = q.get('slug') ?? '';
    const name = q.get('name') ?? '';
    await app.db.storeTag.upsert({ where: { slug }, update: { name }, create: { slug, name } });
    return 'ok';
  },
  '/notify': async (q) => {
    const user = await app.db.user.findFirstOrThrow({ where: { phone: q.get('phone') } });
    await app.db.notification.create({
      data: { userId: user.id, type: 'system', title: q.get('title') ?? '', body: 'E2E', data: {} },
    });
    return 'ok';
  },
};

createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  Promise.resolve(actions[url.pathname]?.(url.searchParams)).then(
    (out) => res.writeHead(out ? 200 : 404, { 'content-type': 'text/plain' }).end(out ?? ''),
    (err: unknown) => res.writeHead(500).end(String(err)),
  );
}).listen(CONTROL_PORT, '127.0.0.1');
