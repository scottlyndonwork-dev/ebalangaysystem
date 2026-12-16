import type { Page } from '@playwright/test';
import {
  addStaff,
  callApi,
  control,
  createStore,
  expect,
  newVisitor,
  randomPhone,
  signIn,
  test,
} from './helpers';

const PNG = {
  name: 'logo.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  ),
};

const openTab = (page: Page, name: string) =>
  page
    .getByRole('navigation', { name: 'Settings pages' })
    .getByRole('link', { name, exact: true })
    .click();

async function saveCard(page: Page, card: string, button = 'Save changes') {
  const region = page.getByRole('region', { name: card, exact: true });
  await region.getByRole('button', { name: button, exact: true }).click();
  await expect(region.getByText('Saved.')).toBeVisible();
}

test('an owner changes every store setting, and the changes stay', async ({ page }) => {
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
  const store = await createStore(page, phone, 'Kusina ni Nena');
  await control('activate', { id: store.id });
  await control('tag', { slug: 'e2e-lechon', name: 'E2E Lechon' });
  const product = await callApi(page, 'POST', `/v1/merchants/${store.id}/products`, {
    name: 'Lechon Baboy',
    basePriceCentavos: 50_000,
    trackInventory: true,
    initialStock: 0,
  });
  expect(product.status, JSON.stringify(product.json)).toBe(201);

  // Profile
  await page.goto(`/s/${store.id}/settings`);
  await expect(page).toHaveURL(`/s/${store.id}/settings/profile`);
  await expect(page.getByRole('combobox', { name: 'Type of business' })).toBeDisabled();
  await page.getByLabel('Store name').fill('');
  await page
    .getByRole('region', { name: 'Store details', exact: true })
    .getByRole('button', { name: 'Save changes' })
    .click();
  await expect(page.getByText('Fill this in.')).toBeVisible();
  await page.getByLabel('Store name').fill('Lechon ni Nena');
  await saveCard(page, 'Store details');
  // The name in the top bar follows.
  await expect(page.getByRole('banner').getByText('Lechon ni Nena')).toBeVisible();

  const logo = page.getByRole('region', { name: 'Logo', exact: true });
  await logo.locator('input[type=file]').setInputFiles(PNG);
  await expect(logo.getByRole('img', { name: 'Logo' })).toBeVisible();
  await logo.getByRole('button', { name: 'Remove' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
  await expect(logo.getByRole('img', { name: 'Logo' })).toHaveCount(0);

  await page.getByRole('checkbox', { name: 'E2E Lechon' }).click();
  await saveCard(page, 'Store tags', 'Save tags');

  // Hours
  await openTab(page, 'Hours');
  await page.getByRole('switch', { name: 'Open on Sunday' }).click();
  await saveCard(page, 'Opening hours', 'Save weekly hours');

  // Delivery distance
  await openTab(page, 'Location and delivery');
  await page.getByLabel('How far you deliver').fill('7000');
  await saveCard(page, 'Location and delivery distance');

  // Ordering
  await openTab(page, 'Ordering');
  await page.getByLabel('Usual preparation time').fill('999');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Enter a preparation time from 0 to 240 minutes.')).toBeVisible();
  await page.getByLabel('Usual preparation time').fill('35');
  await page.getByLabel('Smallest order').fill('150.50');
  await page.getByRole('combobox', { name: 'Order ahead' }).click();
  await page.getByRole('option', { name: 'At least 24 hours ahead' }).click();
  await page.getByRole('switch', { name: 'Accept new orders automatically' }).click();
  await saveCard(page, 'Order rules');
  await expect(page.getByText('we pay you 50% of the price')).toBeVisible();

  // A sold-out key item pauses the store at once; taking it off the list reopens it.
  await page.getByLabel('Add a key item').fill('lechon');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('button', { name: 'Add Lechon Baboy' }).click();
  const keyItems = page.getByRole('list', { name: 'Key items' });
  await expect(keyItems.getByText('Sold out')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Paused', exact: true })).toBeVisible();
  await keyItems.getByRole('button', { name: 'Remove Lechon Baboy' }).click();
  await expect(page.getByText('No key items.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Paused', exact: true })).toHaveCount(0);

  // Performance
  await openTab(page, 'Performance');
  await expect(page.getByText('No orders yet')).toBeVisible();
  await expect(page.getByText('– of 4.50 · Not yet')).toBeVisible();

  // Everything is still there on a fresh load.
  await page.goto(`/s/${store.id}/settings/profile`);
  await expect(page.getByLabel('Store name')).toHaveValue('Lechon ni Nena');
  await expect(page.getByRole('checkbox', { name: 'E2E Lechon' })).toBeChecked();
  await page.goto(`/s/${store.id}/settings/hours`);
  await expect(page.getByRole('switch', { name: 'Open on Monday' })).toBeChecked();
  await expect(page.getByRole('switch', { name: 'Open on Sunday' })).not.toBeChecked();
  await page.goto(`/s/${store.id}/settings/delivery`);
  await expect(page.getByText('7 km from your store')).toBeVisible();
  await page.goto(`/s/${store.id}/settings/ordering`);
  await expect(page.getByLabel('Usual preparation time')).toHaveValue('35');
  await expect(page.getByLabel('Smallest order')).toHaveValue('150.50');
  await expect(page.getByRole('combobox', { name: 'Order ahead' })).toHaveText(
    'At least 24 hours ahead',
  );
  await expect(page.getByRole('switch', { name: 'Accept new orders' })).toBeChecked();
});

test('staff need the right permissions for settings and key items', async ({ page, browser }) => {
  const owner = randomPhone();
  await page.goto('/login');
  await signIn(page, owner);
  const store = await createStore(page, owner, 'Tindahan ni Berto');
  const cashier = randomPhone();
  await addStaff(page, store.id, cashier, 'cashier');
  const editor = randomPhone();
  await addStaff(page, store.id, editor, 'cashier', ['settings.edit']);

  const theirs = await newVisitor(browser);
  await signIn(theirs, cashier);
  await expect(theirs).toHaveURL(`/s/${store.id}/dashboard`);
  await theirs.goto(`/s/${store.id}/settings/ordering`);
  await expect(theirs.getByText('You do not have access to this page')).toBeVisible();
  const refused = await callApi(theirs, 'PATCH', `/v1/merchants/${store.id}`, { name: 'Mine' });
  expect(refused.status).toBe(403);

  const other = await newVisitor(browser);
  await signIn(other, editor);
  await expect(other).toHaveURL(`/s/${store.id}/dashboard`);
  await other.goto(`/s/${store.id}/settings/ordering`);
  await expect(other.getByRole('button', { name: 'Save changes' })).toBeVisible();
  await expect(
    other.getByText('Only people who can edit the catalog can change this list.'),
  ).toBeVisible();
  await expect(other.getByLabel('Add a key item')).toHaveCount(0);
});
