import type { Product, PublicProduct } from '@ebalangay/shared';
import { callApi, control, createStore, expect, randomPhone, signIn, test } from './helpers';

test('discounts: create a running one, see the sale price, edit, end and cancel', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const phone = randomPhone();
  await page.goto('/login');
  await signIn(page, phone);
  const store = await createStore(page, phone, 'Turon ni Lola');
  await control('activate', { id: store.id });
  const add = async (name: string, basePriceCentavos: number) => {
    const res = await callApi(page, 'POST', `/v1/merchants/${store.id}/products`, {
      name,
      basePriceCentavos,
    });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    return res.json as Product;
  };
  const turon = await add('Turon', 5_000);
  await add('Buko juice', 4_000);

  await page.goto(`/s/${store.id}/promotions`);
  const table = page.getByRole('table', { name: 'Discounts' });
  await expect(table).toContainText('No discounts yet.');

  // Running from midnight today, for one item.
  await page.getByRole('button', { name: 'New discount' }).click();
  let dialog = page.getByRole('dialog', { name: 'New discount' });
  await dialog.getByLabel('Name').fill('Merienda treat');
  await dialog.getByLabel('Percent off (1 to 90)').fill('20');
  await dialog.getByRole('combobox', { name: 'Applies to' }).click();
  await page.getByRole('option', { name: 'Chosen items' }).click();
  await dialog.getByLabel('Items').fill('turon');
  await dialog.getByLabel('Items').press('Enter');
  await dialog.getByRole('button', { name: 'Add Turon' }).click();
  await dialog.getByLabel('Start time').fill('00:00');
  await dialog.getByRole('button', { name: 'Create discount' }).click();
  await expect(page.getByRole('status')).toHaveText('Discount created.');
  const row = table.getByRole('row', { name: /Merienda treat/ });
  await expect(row).toContainText('Running');
  await expect(row).toContainText('20% off');
  await expect(row).toContainText('1 item');

  const sale = await callApi(page, 'GET', `/v1/stores/${store.id}/products/${turon.id}`);
  expect(sale.json as PublicProduct).toMatchObject({
    salePriceCentavos: 4_000,
    storeDiscount: { name: 'Merienda treat', percentBps: 2_000 },
  });

  // Once running, only the name and the end can change.
  await page.getByRole('button', { name: 'Edit Merienda treat' }).click();
  dialog = page.getByRole('dialog', { name: 'Edit discount' });
  await expect(dialog).toContainText('This discount is running.');
  await expect(dialog.getByLabel('Percent off (1 to 90)')).toBeDisabled();
  await dialog.getByLabel('Name').fill('Merienda deal');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('status')).toHaveText('Discount saved.');

  await page.getByRole('button', { name: 'End Merienda deal now' }).click();
  await page
    .getByRole('dialog', { name: 'End Merienda deal now?' })
    .getByRole('button', { name: 'End now' })
    .click();
  await expect(page.getByRole('status')).toHaveText('Merienda deal has ended.');
  await expect(table.getByRole('row', { name: /Merienda deal/ })).toContainText('Ended');
  const after = await callApi(page, 'GET', `/v1/stores/${store.id}/products/${turon.id}`);
  expect(after.json as PublicProduct).toMatchObject({ salePriceCentavos: null });

  // A fixed amount on every item, starting later, then cancelled.
  await page.getByRole('button', { name: 'New discount' }).click();
  dialog = page.getByRole('dialog', { name: 'New discount' });
  await dialog.getByLabel('Name').fill('Payday');
  await dialog.getByRole('combobox', { name: 'Type of discount' }).click();
  await page.getByRole('option', { name: 'Fixed amount' }).click();
  await dialog.getByLabel('Amount off each item').fill('15');
  await dialog.getByRole('button', { name: 'Create discount' }).click();
  await expect(page.getByRole('status')).toHaveText('Discount created.');
  const payday = table.getByRole('row', { name: /Payday/ });
  await expect(payday).toContainText('Scheduled');
  await expect(payday).toContainText('₱15.00 off each item');
  await expect(payday).toContainText('Every item');

  await page.getByRole('button', { name: 'Cancel Payday' }).click();
  await page
    .getByRole('dialog', { name: 'Cancel Payday?' })
    .getByRole('button', { name: 'Cancel', exact: true })
    .click();
  await expect(page.getByRole('status')).toHaveText('Payday is cancelled.');
  await page.getByLabel('Show').selectOption('cancelled');
  await expect(table.getByRole('row')).toHaveCount(2);
  await expect(table).toContainText('Payday');
});

test('vouchers: create, see uses, edit, pause and resume', async ({ page }) => {
  test.setTimeout(90_000);
  const phone = randomPhone();
  await page.goto('/login');
  await signIn(page, phone);
  const store = await createStore(page, phone, 'Puto ni Inday');
  await control('activate', { id: store.id });

  await page.goto(`/s/${store.id}/promotions`);
  await page.getByRole('link', { name: 'Vouchers' }).click();
  await expect(page).toHaveURL(/\/promotions\/vouchers$/);
  const table = page.getByRole('table', { name: 'Vouchers' });
  await expect(table).toContainText('No vouchers yet.');

  const code = `PUTO${Date.now().toString().slice(-6)}`;
  await page.getByRole('button', { name: 'New voucher' }).click();
  let dialog = page.getByRole('dialog', { name: 'New voucher' });
  await dialog.getByLabel('Code', { exact: true }).fill(code.toLowerCase());
  await dialog.getByLabel('Title').fill('20 off merienda');
  await dialog.getByLabel('Amount off').fill('20');
  await dialog.getByLabel('Total uses').fill('50');
  await dialog.getByLabel('Start time').fill('00:00');
  await dialog.getByRole('button', { name: 'Create voucher' }).click();
  await expect(page.getByRole('status')).toHaveText(`Voucher ${code} created.`);
  const row = table.getByRole('row', { name: new RegExp(code) });
  await expect(row).toContainText('Running');
  await expect(row).toContainText('₱20.00 off');
  await expect(row).toContainText('0 of 50');

  // Only the title, end, limit and visibility can change.
  await page.getByRole('button', { name: `Edit ${code}` }).click();
  dialog = page.getByRole('dialog', { name: 'Edit voucher' });
  await expect(dialog.getByLabel('Code', { exact: true })).toBeDisabled();
  await dialog.getByLabel('Total uses').fill('');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('status')).toHaveText(`Voucher ${code} saved.`);
  await expect(row).toContainText('0, no limit');

  await page.getByRole('button', { name: `Pause ${code}` }).click();
  await expect(page.getByRole('status')).toHaveText(`${code} is paused.`);
  await expect(row).toContainText('Paused');
  await page.getByLabel('Show').selectOption('active');
  await expect(table).toContainText('No vouchers here.');
  await page.getByLabel('Show').selectOption('paused');
  await page.getByRole('button', { name: `Resume ${code}` }).click();
  await expect(page.getByRole('status')).toHaveText(`${code} is on again.`);
});

test('flash sales and platform events: create with a countdown, join, change and leave', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const phone = randomPhone();
  await page.goto('/login');
  await signIn(page, phone);
  const store = await createStore(page, phone, 'Kakanin Corner');
  await control('activate', { id: store.id });
  for (const [name, basePriceCentavos] of [
    ['Bibingka', 6_000],
    ['Suman', 3_000],
  ] as const) {
    const res = await callApi(page, 'POST', `/v1/merchants/${store.id}/products`, {
      name,
      basePriceCentavos,
    });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
  }
  const pick = async (dialog: ReturnType<typeof page.getByRole>, name: string) => {
    await dialog.getByLabel('Items').fill(name.toLowerCase());
    await dialog.getByLabel('Items').press('Enter');
    await dialog.getByRole('button', { name: `Add ${name}` }).click();
  };

  // The store's own sale, starting at the next quarter hour.
  await page.goto(`/s/${store.id}/promotions/flash-sales`);
  const table = page.getByRole('table', { name: 'Flash sales' });
  await expect(table).toContainText('No flash sales yet.');
  await page.getByRole('button', { name: 'New flash sale' }).click();
  let dialog = page.getByRole('dialog', { name: 'New flash sale' });
  await dialog.getByLabel('Name').fill('Lunch rush');
  await dialog.getByLabel('Percent off every item (1 to 90)').fill('25');
  await pick(dialog, 'Bibingka');
  await dialog.getByRole('button', { name: 'Create flash sale' }).click();
  await expect(page.getByRole('status')).toHaveText('Lunch rush created.');
  const row = table.getByRole('row', { name: /Lunch rush/ });
  await expect(row).toContainText('Scheduled');
  await expect(row).toContainText(/Starts in \d+m \d+s|Starts in \d+h \d+m/);
  await expect(row).toContainText('25% off');

  await page.getByRole('button', { name: 'Change items of Lunch rush' }).click();
  dialog = page.getByRole('dialog', { name: 'Items in Lunch rush' });
  await pick(dialog, 'Suman');
  await dialog.getByRole('button', { name: 'Save items' }).click();
  await expect(page.getByRole('status')).toHaveText('Items of Lunch rush saved.');
  await expect(row).toContainText('2 items');

  await page.getByRole('button', { name: 'Cancel Lunch rush' }).click();
  await page
    .getByRole('dialog', { name: 'Cancel Lunch rush?' })
    .getByRole('button', { name: 'Cancel', exact: true })
    .click();
  await expect(row).toContainText('Cancelled');

  // A platform sale: joining needs at least its minimum discount.
  const event = `Payday ${Date.now().toString().slice(-6)}`;
  await control('platform-sale', { name: event, minDiscountBps: '1500' });
  await page.getByRole('link', { name: 'Platform events' }).click();
  const card = page.getByRole('listitem').filter({ hasText: event });
  await expect(card).toContainText('15% off');
  await expect(card).toContainText(/left to join/);
  await card.getByRole('button', { name: `Join ${event}` }).click();
  dialog = page.getByRole('dialog', { name: `Join ${event}` });
  await dialog.getByLabel('Percent off every item (1 to 90)').fill('10');
  await pick(dialog, 'Suman');
  await dialog.getByRole('button', { name: 'Join sale' }).click();
  await expect(dialog).toContainText('This sale needs at least 15% off.');
  await dialog.getByLabel('Percent off every item (1 to 90)').fill('20');
  await dialog.getByRole('button', { name: 'Join sale' }).click();
  await expect(page.getByRole('status')).toHaveText(`You joined ${event}.`);
  await expect(card).toContainText('Joined');
  await expect(card).toContainText('1 item at 20% off');
  await expect(card).toContainText('Suman');

  await card.getByRole('button', { name: `Leave ${event}` }).click();
  await page
    .getByRole('dialog', { name: `Leave ${event}?` })
    .getByRole('button', { name: 'Leave' })
    .click();
  await expect(page.getByRole('status')).toHaveText(`You left ${event}.`);
  await expect(card.getByRole('button', { name: `Join ${event}` })).toBeVisible();
});
