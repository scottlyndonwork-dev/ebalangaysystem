import { randomInt } from 'node:crypto';
import { expect, type Page } from '@playwright/test';

const SMS_URL = 'http://127.0.0.1:4101';

export const randomPhone = () => `+639${String(randomInt(0, 1_000_000_000)).padStart(9, '0')}`;

export async function smsCode(phone: string): Promise<string> {
  const res = await fetch(`${SMS_URL}/?phone=${encodeURIComponent(phone)}`);
  expect(res.ok, 'an SMS code was sent').toBe(true);
  return res.text();
}

/** Signs in (or up) through the login page with an SMS code. */
export async function signIn(page: Page, phone: string): Promise<void> {
  if (!page.url().includes('/login')) await page.goto('/login');
  await page.getByLabel('Mobile number').fill(phone.replace('+63', '0'));
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('6-digit code').waitFor();
  await page.getByLabel('6-digit code').fill(await smsCode(phone));
  await page.getByRole('button', { name: 'Verify' }).click();
  await page.waitForURL((url) => url.pathname !== '/login');
}
