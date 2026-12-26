import type { Page } from '@playwright/test';
import {
  customerDetails,
  enterCode,
  expect,
  newVisitor,
  randomDigits,
  reserve,
  tap,
  test,
} from './helpers';

async function joined(page: Page, digits: string, news: boolean) {
  await reserve(page, digits);
  await customerDetails(page, 'Ella', news);
  await tap(page, 'Skip for now');
  await expect(page.getByRole('heading', { name: "You're in, Ella." })).toBeVisible();
}

test('news can be withdrawn on the account page and stays off', async ({ page }) => {
  await joined(page, randomDigits(), true);
  const news = page.getByText(/^(On|Off)$/);
  await expect(news).toHaveText('On');
  await tap(page, 'Stop news');
  await expect(news).toHaveText('Off');
  await page.reload();
  await expect(page.getByText(/^(On|Off)$/)).toHaveText('Off');
  await expect(page.getByRole('button', { name: 'Send me news' })).toBeVisible();
});

test('edit my details changes the name everywhere on the page', async ({ page }) => {
  await joined(page, randomDigits(), false);
  await tap(page, 'Edit my details');
  await expect(page.getByRole('heading', { name: 'Edit my details' })).toBeVisible();
  await page.getByLabel('First name').fill('Elle');
  await tap(page, 'Save');
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(page.getByRole('heading', { name: "You're in, Elle." })).toBeVisible();
});

test('the invite link uses a random code, never the number', async ({ page }) => {
  const digits = randomDigits();
  await joined(page, digits, false);
  await tap(page, 'Invite your neighbors');
  // No share sheet in a test browser: Facebook and Copy link instead.
  const link = await page.getByRole('textbox', { name: 'Copy link' }).inputValue();
  expect(link).toMatch(/\/\?ref=[A-Za-z0-9]{4,16}$/);
  expect(link).not.toContain(digits.slice(-6));
  await expect(page.getByRole('link', { name: 'Share on Facebook' })).toHaveAttribute(
    'href',
    /facebook\.com\/sharer/,
  );
});

test('deleting the account needs one confirmation and removes the sign-in', async ({
  page,
  browser,
}) => {
  const digits = randomDigits();
  await joined(page, digits, false);

  await tap(page, 'Delete my account');
  await expect(page.getByRole('heading', { name: 'Delete your account?' })).toBeFocused();
  await tap(page, 'Cancel');
  await expect(page.getByRole('heading', { name: 'Delete your account?' })).toHaveCount(0);

  await tap(page, 'Delete my account');
  await page.getByRole('group').getByRole('button', { name: 'Delete my account' }).click();
  await expect(page.getByText('Your account is deleted.')).toBeVisible();

  // The session is gone here...
  await page.goto('/me');
  await expect(page).toHaveURL(/\/login$/);
  // ...and the number is no longer on the list.
  const later = await newVisitor(browser);
  await later.goto('/login');
  await later.getByLabel('Mobile number').fill(digits);
  await tap(later, 'Send my code');
  await enterCode(later, digits);
  await expect(later.getByText("This number isn't on the list yet.")).toBeVisible();
});
