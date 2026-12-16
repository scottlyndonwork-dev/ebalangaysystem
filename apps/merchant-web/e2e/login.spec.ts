import { randomPhone, signIn, expect, test } from './helpers';

test('a new merchant signs up by SMS code, keeps the session, and signs out', async ({
  page,
  context,
}) => {
  const phone = randomPhone();
  await page.goto('/?from=sms');
  await expect(page).toHaveURL(/\/login/);

  await signIn(page, phone);
  await expect(page.getByText('You have no store yet.')).toBeVisible();

  const cookies = await context.cookies();
  for (const name of ['eb_at', 'eb_rt']) {
    const cookie = cookies.find((c) => c.name === name);
    expect(cookie, name).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax' });
  }

  // Expired access token: the next page load renews it without asking to sign in again.
  await context.clearCookies({ name: 'eb_at' });
  await page.reload();
  await expect(page.getByText('You have no store yet.')).toBeVisible();
  // Same for a call made by the page itself.
  await context.clearCookies({ name: 'eb_at' });
  await page.getByRole('button', { name: 'Your account' }).click();
  await page.getByRole('combobox').click();
  await page.getByRole('option', { name: 'Filipino' }).click();
  await expect(page.getByText('Wala ka pang tindahan.')).toBeVisible();

  await page.getByRole('button', { name: 'Mag-sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
  expect((await context.cookies()).filter((c) => c.name.startsWith('eb_') && c.value)).toHaveLength(
    1, // only the language choice
  );
  await page.goto('/');
  await expect(page).toHaveURL(/\/login/);
});

test('wrong details are refused with a clear message', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Mobile number').fill('12345');
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByText('Enter a PH mobile number')).toBeVisible();

  await page.getByRole('tab', { name: 'Password' }).click();
  await page.getByLabel('Mobile number or email').fill('nobody@example.test');
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill('not-the-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('is not correct')).toBeVisible();
});

test('the /api route refuses other sites, admin paths and forged sessions', async ({ request }) => {
  const ours = { 'x-app-platform': 'merchant-web' };
  expect((await request.get('/api/v1/me')).status()).toBe(403);
  expect(
    (
      await request.get('/api/v1/me', { headers: { ...ours, 'sec-fetch-site': 'cross-site' } })
    ).status(),
  ).toBe(403);
  expect((await request.get('/api/v1/admin/merchants', { headers: ours })).status()).toBe(404);
  expect((await request.get('/api/v1/x%2f..%2fadmin', { headers: ours })).status()).toBe(404);
  expect((await request.get('/api/v1/me', { headers: ours })).status()).toBe(401);
});
