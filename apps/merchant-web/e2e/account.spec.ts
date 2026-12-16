import { createStore, randomPhone, signIn, totp, expect, test } from './helpers';

const PASSWORD = 'Sapat-na-Haba-2026!';

test('sets a password, turns on two-step sign-in, and signs in with both', async ({ page }) => {
  const phone = randomPhone();
  await page.goto('/login');
  await signIn(page, phone);
  await createStore(page, phone, 'Botika Butuan');

  await page.goto('/account');
  await page.getByLabel('New password').fill('short');
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByRole('alert').filter({ hasText: '10 characters' })).toBeVisible();
  await page.getByLabel('New password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(page.getByLabel('Current password')).toBeVisible();

  await page.getByRole('button', { name: 'Turn on' }).click();
  await expect(page.getByAltText('QR code for your authenticator app')).toBeVisible();
  const secret = await page.locator('code').innerText();
  await page.getByLabel('6-digit code').fill(totp(secret));
  await page.getByRole('button', { name: 'Confirm and turn on' }).click();
  await expect(page.getByRole('button', { name: 'Turn off' })).toBeVisible();

  await page.getByRole('button', { name: 'Your account' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL(/\/login/);
  await page.getByRole('tab', { name: 'Password' }).click();
  await page.getByLabel('Mobile number or email').fill(phone.replace('+63', '0'));
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Two-step sign-in')).toBeVisible();
  await page.getByLabel('6-digit code').fill(totp(secret, 1));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/s\/.+\/dashboard/);
});
