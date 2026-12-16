import type { Page } from '@playwright/test';
import {
  addStaff,
  callApi,
  createStore,
  expect,
  newVisitor,
  randomPhone,
  signIn,
  test,
} from './helpers';

const team = (page: Page) => page.getByRole('list', { name: 'Your team' });

test('an owner adds a cashier, changes their access, turns it off, and reads the log', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const owner = randomPhone();
  await page.goto('/login');
  await signIn(page, owner);
  const store = await createStore(page, owner, 'Kusina ni Nena');
  await page.goto(`/s/${store.id}/staff`);
  // Owners cannot lock themselves out.
  await expect(team(page).getByRole('listitem')).toHaveCount(1);
  await expect(team(page).getByRole('button', { name: /Turn off/ })).toHaveCount(0);

  const phone = randomPhone();
  const dialog = page.getByRole('dialog');
  const add = dialog.getByRole('button', { name: 'Add a person' });
  await page.getByRole('button', { name: 'Add a person' }).click();
  await add.click();
  await expect(dialog.getByText('Enter a PH mobile number')).toBeVisible();
  await expect(dialog.getByText('Enter a name.')).toBeVisible();
  await dialog.getByLabel('Mobile number').fill(phone.replace('+63', '0'));
  await dialog.getByLabel('Name').fill('Jun');
  await expect(dialog.getByRole('checkbox', { name: 'Handle orders' })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: 'See money' })).not.toBeChecked();
  await add.click();
  await expect(page.getByText('Jun is now on your team.')).toBeVisible();
  const jun = team(page).getByRole('listitem').filter({ hasText: 'Jun' });
  await expect(jun).toContainText(`Cashier · ${phone.replace('+63', '0')}`);

  // The same number twice
  await page.getByRole('button', { name: 'Add a person' }).click();
  await dialog.getByLabel('Mobile number').fill(phone);
  await dialog.getByLabel('Name').fill('Jun again');
  await add.click();
  await expect(dialog.getByText('This person is already on your team')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();

  const theirs = await newVisitor(browser);
  await signIn(theirs, phone);
  const menu = theirs.getByRole('navigation', { name: 'Store menu' });
  await expect(menu.getByRole('link', { name: 'Orders' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Store settings' })).toHaveCount(0);

  // From cashier to kitchen, with access of their own
  await jun.getByRole('button', { name: 'Change Jun' }).click();
  await dialog.getByRole('combobox', { name: 'Role' }).click();
  await page.getByRole('option', { name: 'Kitchen' }).click();
  await expect(dialog.getByRole('checkbox', { name: 'Update stock' })).toBeChecked();
  await dialog.getByRole('checkbox', { name: 'Update stock' }).click();
  await dialog.getByRole('checkbox', { name: 'Handle orders' }).click();
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog.getByText('Choose at least one.')).toBeVisible();
  await dialog.getByRole('checkbox', { name: 'Change store settings' }).click();
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(jun).toContainText('Kitchen (custom access)');
  await theirs.reload();
  await expect(menu.getByRole('link', { name: 'Store settings' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Orders' })).toHaveCount(0);

  await jun.getByRole('button', { name: 'Turn off access for Jun' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Turn off access' }).click();
  await expect(jun.getByText('Access off')).toBeVisible();
  await theirs.reload();
  await expect(theirs.getByText('Page not found')).toBeVisible();
  await jun.getByRole('button', { name: 'Turn on access for Jun' }).click();
  await expect(jun.getByText('Access off')).toHaveCount(0);
  await theirs.goto(`/s/${store.id}/dashboard`);
  await expect(menu).toBeVisible();

  // Activity: newest first, and by person
  const renamed = await callApi(theirs, 'PATCH', `/v1/merchants/${store.id}`, { name: 'Nena+Jun' });
  expect(renamed.status).toBe(200);
  await page
    .getByRole('navigation', { name: 'Staff pages' })
    .getByRole('link', { name: 'Activity' })
    .click();
  const log = page.getByRole('list', { name: 'Activity' });
  const entry = (n: number) => log.getByRole('listitem').nth(n);
  await expect(entry(0)).toContainText(/Changed the store settings.*Jun/);
  await expect(entry(1)).toContainText('Turned on access for Jun');
  await expect(entry(2)).toContainText('Turned off access for Jun');
  await expect(log.getByText('Added Jun to the team')).toBeVisible();
  await page.getByRole('combobox', { name: 'Person' }).click();
  await page.getByRole('option', { name: 'Jun' }).click();
  await expect(page).toHaveURL(/\?person=/);
  await expect(log.getByRole('listitem')).toHaveCount(1);

  // Older entries load on request.
  for (let i = 0; i < 22; i += 1) {
    await callApi(page, 'PATCH', `/v1/merchants/${store.id}`, { name: `Nena ${i}` });
  }
  await page.goto(`/s/${store.id}/staff/activity`);
  await expect(log.getByText('Started the store application')).toHaveCount(0);
  await page.getByRole('button', { name: 'Show older' }).click();
  await expect(log.getByText('Started the store application')).toBeVisible();
});

test('a team lead can only give access they have and cannot touch the owner', async ({
  page,
  browser,
}) => {
  const owner = randomPhone();
  await page.goto('/login');
  await signIn(page, owner);
  const store = await createStore(page, owner, 'Tindahan ni Berto');
  const lead = randomPhone();
  await addStaff(page, store.id, lead, 'cashier', ['orders.manage', 'staff.manage']);

  const theirs = await newVisitor(browser);
  await signIn(theirs, lead);
  await expect(theirs).toHaveURL(`/s/${store.id}/dashboard`);
  await theirs.goto(`/s/${store.id}/staff`);
  // Only their own name: nothing on the owner, and no turning anyone off.
  await expect(team(theirs).getByRole('listitem')).toHaveCount(2);
  await expect(team(theirs).getByRole('button')).toHaveCount(1);
  await team(theirs).getByRole('button', { name: 'Change E2E Staff' }).click();
  const dialog = theirs.getByRole('dialog');
  await expect(dialog.getByText('You cannot change your own access.')).toBeVisible();
  await dialog.getByLabel('Name').fill('Ana');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(team(theirs).getByText('Ana')).toBeVisible();

  await theirs.getByRole('button', { name: 'Add a person' }).click();
  await expect(dialog.getByRole('checkbox', { name: 'See money' })).toBeDisabled();
  await dialog.getByLabel('Mobile number').fill(randomPhone());
  await dialog.getByLabel('Name').fill('Rico');
  await dialog.getByRole('button', { name: 'Add a person' }).click();
  await expect(team(theirs).getByText('Rico')).toBeVisible();

  const refused = await callApi(theirs, 'POST', `/v1/merchants/${store.id}/staff`, {
    phone: randomPhone(),
    displayName: 'Sneaky',
    rolePreset: 'cashier',
    permissions: ['finance.view'],
  });
  expect(refused.status).toBe(403);
});
