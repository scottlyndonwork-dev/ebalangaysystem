import type { Page } from '@playwright/test';
import { ageCodes, e164, expect, randomDigits, smsCode, tap, test } from './helpers';

async function toCodeStep(page: Page, digits: string) {
  await page.goto('/');
  await page.getByLabel('Mobile number').fill(digits);
  await page.locator('form button[type=submit]').first().click();
  await expect(page.getByLabel('6-digit code')).toBeVisible();
}

test('a short number is caught before any code is sent', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Mobile number').fill('91712');
  await page.locator('form button[type=submit]').first().click();
  await expect(
    page.getByText('That number looks short. It should have 10 digits after +63.'),
  ).toBeVisible();
});

test('a wrong code is refused and the right one still works', async ({ page }) => {
  const digits = randomDigits();
  await toCodeStep(page, digits);
  const right = await smsCode(digits);
  const wrong = right === '000000' ? '111111' : '000000';
  await page.getByLabel('6-digit code').fill(wrong);
  await expect(
    page.getByText("That code doesn't match. Check the text and try again."),
  ).toBeVisible();
  await page.getByLabel('6-digit code').fill(right);
  await expect(page.getByLabel('First name')).toBeVisible();
});

test('an expired code asks for a new one', async ({ page }) => {
  const digits = randomDigits();
  await toCodeStep(page, digits);
  const code = await smsCode(digits);
  await ageCodes(digits, 6 * 60);
  await page.getByLabel('6-digit code').fill(code);
  await expect(page.getByText('That code has expired. Send a new one.')).toBeVisible();
  // The account is not made by an expired code.
  await expect(page.getByLabel('First name')).toHaveCount(0);
});

test('a fourth code within 15 minutes is refused with the wait in minutes', async ({ page }) => {
  const digits = randomDigits();
  const ask = () =>
    page.request.post('/api/v1/waitlist/code', {
      headers: { 'x-app-platform': 'waitlist' },
      data: { phone: e164(digits) },
    });
  for (let i = 0; i < 3; i += 1) {
    expect((await ask()).status()).toBe(200);
    await ageCodes(digits);
  }
  await page.goto('/');
  await page.getByLabel('Mobile number').fill(digits);
  await page.locator('form button[type=submit]').first().click();
  await expect(
    page.getByText(/^You've asked for 3 codes\. Try again in \d+ minutes\.$/),
  ).toBeVisible();
  await expect(page.getByLabel('6-digit code')).toHaveCount(0);
});

test('"Send a new one" waits 60 seconds', async ({ page }) => {
  await toCodeStep(page, randomDigits());
  await expect(page.getByRole('button', { name: /^Send a new one in \d+ s$/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Change number' })).toBeEnabled();
  await tap(page, 'Change number');
  await expect(page).toHaveURL(/\/$/);
});
