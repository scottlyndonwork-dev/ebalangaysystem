import { randomInt } from 'node:crypto';
import { type Browser, expect, type Page, test as base } from '@playwright/test';

/** The test API's side door; see apps/api/test/e2e-server.ts. */
const CONTROL_URL = 'http://127.0.0.1:4111';

/** Each visitor gets an address of their own, so per-IP code limits apply as in real life. */
const visitor = () => ({
  'x-real-ip': `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`,
});

export const test = base.extend({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured argument
  extraHTTPHeaders: async ({}, provide) => provide(visitor()),
});
export { expect };

/** Ten digits after +63, as typed on the site. */
export const randomDigits = () => `9${String(randomInt(0, 1_000_000_000)).padStart(9, '0')}`;
export const e164 = (digits: string) => `+63${digits}`;

export async function control(
  action: 'sms' | 'age-otp' | 'events',
  query: Record<string, string>,
): Promise<string> {
  const res = await fetch(`${CONTROL_URL}/${action}?${new URLSearchParams(query)}`);
  const text = await res.text();
  expect(res.ok, `${action}: ${text}`).toBe(true);
  return text;
}

const lastRead = new Map<string, string>();

/** The newest code texted to this number that the test hasn't used yet; waits for it to arrive. */
export async function smsCode(digits: string): Promise<string> {
  let code = '';
  await expect
    .poll(async () => {
      // Empty (404) until the API has sent it.
      const res = await fetch(`${CONTROL_URL}/sms?${new URLSearchParams({ phone: e164(digits) })}`);
      code = res.ok ? await res.text() : '';
      return /^\d{6}$/.test(code) && code !== lastRead.get(digits);
    })
    .toBe(true);
  lastRead.set(digits, code);
  return code;
}

/** Skips the 60-second wait before another code (and, with more, the 15-minute window). */
export const ageCodes = (digits: string, secs = 61) =>
  control('age-otp', { phone: e164(digits), secs: String(secs) });

/** Another person on another phone. */
export async function newVisitor(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ locale: 'en-US', extraHTTPHeaders: visitor() });
  return context.newPage();
}

/** Number on a landing page, then the texted code: lands on the details step. */
export async function reserve(page: Page, digits: string, path = '/'): Promise<void> {
  await page.goto(path);
  await page.getByLabel('Mobile number').first().fill(digits);
  await page.locator('form button[type=submit]').first().click();
  await enterCode(page, digits);
}

export async function enterCode(page: Page, digits: string): Promise<void> {
  await expect(page.getByLabel('6-digit code')).toBeVisible();
  await page.getByLabel('6-digit code').fill(await smsCode(digits));
}

export async function pickBarangay(page: Page, search = 'Ampayon'): Promise<void> {
  await page.getByLabel('Search barangays').fill(search);
  await page.getByRole('radio', { name: search }).check();
}

/** Customer details with the news box left as it is (unticked unless `news`). */
export async function customerDetails(page: Page, name = 'Ana', news = false): Promise<void> {
  await expect(
    page.getByRole('heading', { name: 'Your account is reserved. Who do we say hi to?' }),
  ).toBeVisible();
  await page.getByLabel('First name').fill(name);
  await pickBarangay(page);
  if (news) await page.getByLabel(/Send me eBalangay news/).check();
  await page.getByRole('button', { name: 'Continue' }).click();
}

export async function businessDetails(page: Page, name = 'Ben', business = 'Ben Store') {
  await page.getByLabel('First name').fill(name);
  await page.getByLabel('Business name').fill(business);
  await page.getByLabel('Business type').selectOption({ label: 'Sari-sari store' });
  await pickBarangay(page);
  await page.getByRole('button', { name: 'Continue' }).click();
}

export const tap = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' }).click();

/** "Question n of total" on the current screen. */
export const progress = (page: Page) => page.getByText(/^Question \d+ of \d+$/);
