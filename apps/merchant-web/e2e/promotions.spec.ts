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
