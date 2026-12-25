import { createHmac, randomInt } from 'node:crypto';
import type { Merchant, MerchantPermission, StaffRolePreset } from '@ebalangay/shared';
import { type Browser, expect, type Page, test as base } from '@playwright/test';

const CONTROL_URL = 'http://127.0.0.1:4101';

/** Each visitor gets an address of their own, so the API's per-IP login limits apply as in real life. */
const visitor = () => ({
  'x-real-ip': `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`,
});

export const test = base.extend({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured argument
  extraHTTPHeaders: async ({}, provide) => provide(visitor()),
});
export { expect };

/** Another person in a separate browser session, on the login page. */
export async function newVisitor(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ locale: 'en-US', extraHTTPHeaders: visitor() });
  const page = await context.newPage();
  await page.goto('/login');
  return page;
}

export const randomPhone = () => `+639${String(randomInt(0, 1_000_000_000)).padStart(9, '0')}`;

/** The test API's side door; see apps/api/test/e2e-server.ts. */
export async function control(
  action:
    | 'sms'
    | 'activate'
    | 'reject'
    | 'notify'
    | 'tag'
    | 'wholesale-order'
    | 'order'
    | 'review'
    | 'platform-sale'
    | 'followers'
    | 'ad',
  query: Record<string, string>,
): Promise<string> {
  const res = await fetch(`${CONTROL_URL}/${action}?${new URLSearchParams(query)}`);
  const text = await res.text();
  expect(res.ok, `${action}: ${text}`).toBe(true);
  return text;
}

/** Signs in (or up) through the login page with an SMS code. */
export async function signIn(page: Page, phone: string): Promise<void> {
  if (!page.url().includes('/login')) await page.goto('/login');
  await page.getByLabel('Mobile number').fill(phone.replace('+63', '0'));
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('6-digit code').waitFor();
  await page.getByLabel('6-digit code').fill(await control('sms', { phone }));
  await page.getByRole('button', { name: 'Verify' }).click();
  await page.waitForURL((url) => url.pathname !== '/login');
}

/** Calls the API the way the app's own pages do, with the signed-in session. */
export async function callApi(
  page: Page,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; json: unknown }> {
  return page.evaluate(
    async (r) => {
      const res = await fetch(`/api${r.path}`, {
        method: r.method,
        headers: {
          'x-app-platform': 'merchant-web',
          ...(r.body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(r.body === undefined ? {} : { body: JSON.stringify(r.body) }),
      });
      return { status: res.status, json: await res.json().catch(() => null) };
    },
    { method, path, body },
  );
}

export async function createStore(page: Page, phone: string, name: string): Promise<Merchant> {
  const res = await callApi(page, 'POST', '/v1/merchants', {
    name,
    businessType: 'restaurant',
    phone,
    addressLine: 'J.C. Aquino Ave',
    barangay: 'Libertad',
    city: 'Butuan City',
    location: { lat: 8.9475, lng: 125.5406 },
  });
  expect(res.status, JSON.stringify(res.json)).toBeLessThan(300);
  return res.json as Merchant;
}

export async function addStaff(
  page: Page,
  storeId: string,
  phone: string,
  rolePreset: StaffRolePreset,
  permissions?: MerchantPermission[],
): Promise<void> {
  const res = await callApi(page, 'POST', `/v1/merchants/${storeId}/staff`, {
    phone,
    displayName: 'E2E Staff',
    rolePreset,
    ...(permissions ? { permissions } : {}),
  });
  expect(res.status, JSON.stringify(res.json)).toBeLessThan(300);
}

/** RFC 6238 code; `step` 1 gives the next one, since a used code can't be used again. */
export function totp(secret: string, step = 0): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...secret].map((c) => alphabet.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + step));
  const mac = createHmac('sha1', key).update(counter).digest();
  const offset = (mac.at(-1) ?? 0) & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
