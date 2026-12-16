import type { Page } from '@playwright/test';
import { addStaff, control, expect, newVisitor, randomPhone, signIn, test } from './helpers';

const PDF = { name: 'scan.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 e2e') };

const save = (page: Page) => page.getByRole('button', { name: 'Save and continue' }).click();
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });

async function upload(page: Page, section: string) {
  const group = page.getByRole('region', { name: section });
  await group.locator('input[type=file]').setInputFiles(PDF);
  await expect(group.getByText('Received')).toBeVisible();
}

test.use({ geolocation: { latitude: 8.9512, longitude: 125.5301 }, permissions: ['geolocation'] });

test('a new merchant signs up, applies, waits, fixes what we refuse, and is approved', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  // The test's own visitor-IP header must not reach file storage, which refuses unknown headers.
  await page.route('**/dev-uploads/**', async (route) => {
    const headers = await route.request().allHeaders();
    delete headers['x-real-ip'];
    await route.continue({ headers });
  });
  const phone = randomPhone();
  await page.goto('/login');
  await signIn(page, phone);
  await page.getByRole('link', { name: 'Open a store' }).click();

  // 1. Business
  await save(page);
  await expect(page.getByText('Fill this in.').first()).toBeVisible();
  await page.getByLabel('Store name').fill('Botika ni Nena');
  await page.getByRole('combobox', { name: 'Type of business' }).click();
  await page.getByRole('option', { name: 'Pharmacy' }).click();
  await page.getByLabel('Street address').fill('J.C. Aquino Ave');
  await page.getByLabel('Barangay').fill('Libertad');
  await save(page);

  // 2. Documents: a pharmacy also needs its FDA licence
  await expect(heading(page, 'Documents')).toBeVisible();
  const storeId = new URL(page.url()).pathname.split('/')[2] ?? '';
  const id = page.getByRole('region', { name: 'Valid ID of the owner' });
  await id
    .locator('input[type=file]')
    .setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
  await expect(id.getByText('Use a photo (JPG, PNG, WebP) or a PDF.')).toBeVisible();
  await id.getByLabel('Expiry date').fill('2031-05-20');
  await upload(page, 'Valid ID of the owner');
  await expect(id.getByText('Expires May 20, 2031')).toBeVisible();
  await upload(page, "Mayor's permit");
  await upload(page, 'DTI or SEC registration');
  await upload(page, 'BIR registration (Form 2303)');
  await upload(page, 'FDA License to Operate');

  // Nothing can be sent while steps are missing.
  await page.goto(`/apply/${storeId}/status`);
  await expect(page.getByRole('button', { name: 'Send application' })).toBeDisabled();
  await page.goto(`/apply/${storeId}`);

  // 3. Location
  await expect(heading(page, 'Location')).toBeVisible();
  await save(page);
  await expect(page.getByText('Set your store location first.')).toBeVisible();
  await page.getByRole('button', { name: 'Use my current location' }).click();
  await page.getByLabel('How far you deliver').fill('7000');
  await expect(page.getByText('7 km from your store')).toBeVisible();
  await save(page);

  // 4. Hours and a holiday
  await expect(heading(page, 'Hours')).toBeVisible();
  await page.getByRole('switch', { name: 'Open on Sunday' }).click();
  await page.getByLabel('Monday: Closes').fill('');
  await save(page);
  await expect(page.getByText('Enter both times.').first()).toBeVisible();
  await page.getByLabel('Monday: Closes').fill('21:00');
  await page.getByLabel('Date', { exact: true }).fill('2030-12-25');
  await page.getByLabel('Note').fill('Christmas');
  await page.getByRole('button', { name: 'Add day' }).click();
  await expect(page.getByText('Closed all day · Christmas')).toBeVisible();
  await save(page);

  // 5. Payouts
  await expect(heading(page, 'Payouts')).toBeVisible();
  await page.getByLabel('Account name').fill('Nena Cruz');
  await page.getByLabel('Account mobile number').fill('12345');
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByText('Enter a PH mobile number')).toBeVisible();
  await page.getByLabel('Account mobile number').fill('0917 123 4567');
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByText('GCash •••• 4567')).toBeVisible();
  await page.getByRole('link', { name: 'Continue' }).click();

  // 6. Plan, 7. send
  await page.getByRole('button', { name: 'Choose this plan' }).click();
  await page.getByRole('button', { name: 'Send application' }).click();
  await expect(heading(page, 'Your application is under review')).toBeVisible();

  // Answers are locked while we review, and the store page says so too.
  await page.goto(`/apply/${storeId}/documents`);
  await expect(page).toHaveURL(`/apply/${storeId}/status`);
  await page.goto('/');
  await expect(page.getByText('We are reviewing your application.')).toBeVisible();

  // We ask for changes: the reason shows, and the refused document must be replaced.
  await control('reject', { id: storeId, reason: 'The BIR form is blurry' });
  await page.getByRole('link', { name: 'See your application' }).click();
  await expect(page).toHaveURL(`/apply/${storeId}/documents`);
  await expect(page.getByText('Not accepted')).toBeVisible();
  await page.goto(`/apply/${storeId}/status`);
  await expect(heading(page, 'Your application needs changes')).toBeVisible();
  await expect(page.getByText('The BIR form is blurry').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send again' })).toBeDisabled();
  await page.goto(`/apply/${storeId}/documents`);
  await upload(page, 'BIR registration (Form 2303)');
  await page.goto(`/apply/${storeId}/status`);
  await page.getByRole('button', { name: 'Send again' }).click();
  await expect(heading(page, 'Your application is under review')).toBeVisible();

  // Saved answers are the ones typed.
  await control('reject', { id: storeId, reason: 'Check your hours' });
  await page.goto(`/apply/${storeId}/hours`);
  await expect(page.getByLabel('Monday: Closes')).toHaveValue('21:00');
  await expect(page.getByRole('switch', { name: 'Open on Sunday' })).not.toBeChecked();

  // Only the owner sees the application.
  const manager = randomPhone();
  await addStaff(page, storeId, manager, 'manager');
  const theirs = await newVisitor(browser);
  await signIn(theirs, manager);
  await expect(theirs).toHaveURL(`/s/${storeId}/dashboard`);
  await theirs.goto(`/apply/${storeId}/payout`);
  await expect(theirs.getByText('You do not have access to this page')).toBeVisible();

  await control('activate', { id: storeId });
  await page.goto(`/apply/${storeId}/status`);
  await expect(heading(page, 'Your store is approved')).toBeVisible();
});
