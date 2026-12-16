import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { Headers } from '@ebalangay/shared';
import type { FastifyInstance } from 'fastify';

/**
 * The web apps' servers call the API for the browser, so without this every visitor would share
 * the web server's IP (and its per-IP limits). Register before anything that reads req.ip.
 */
export function registerWebProxyIp(app: FastifyInstance, secret: string | undefined): void {
  if (!secret) return;
  const expected = Buffer.from(secret);
  app.addHook('onRequest', async (req) => {
    const given = req.headers[Headers.WEB_PROXY_SECRET];
    const ip = req.headers[Headers.WEB_CLIENT_IP];
    if (typeof given !== 'string' || typeof ip !== 'string' || !isIP(ip)) return;
    const actual = Buffer.from(given);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return;
    Object.defineProperty(req, 'ip', { value: ip, configurable: true });
  });
}
