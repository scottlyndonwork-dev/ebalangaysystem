/**
 * API for browser tests (apps/merchant-web/e2e): the real app on the TEST database, with SMS kept
 * in memory. A second, loopback-only port hands out the last code. Never used outside tests.
 */
import { createServer } from 'node:http';
import './setup.js';
import { buildTestApp, testEnv } from './helpers.js';

const PORT = Number(process.env.E2E_API_PORT ?? 4100);
const SMS_PORT = PORT + 1;

const dbName = new URL(testEnv().DATABASE_URL).pathname.slice(1);
if (!dbName.endsWith('_test')) throw new Error(`Refusing to run on database "${dbName}"`);

const { app, sms } = await buildTestApp({
  env: { WEB_PROXY_SECRET: process.env.E2E_WEB_PROXY_SECRET },
});
await app.listen({ host: '127.0.0.1', port: PORT });

createServer((req, res) => {
  const phone = new URL(req.url ?? '/', 'http://localhost').searchParams.get('phone') ?? '';
  const code = sms.lastCodeFor(phone);
  res.writeHead(code ? 200 : 404, { 'content-type': 'text/plain' }).end(code ?? '');
}).listen(SMS_PORT, '127.0.0.1');
