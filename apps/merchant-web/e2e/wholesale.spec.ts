import type { Page } from '@playwright/test';
import type { CursorPage, MerchantOrder, Product } from '@ebalangay/shared';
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

test('a store turns on wholesale, sets prices, and prints a receipt for an order', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const phone = randomPhone();
  await page.goto('/login');
  await signIn(page, phone);
  const store = await createStore(page, phone, 'Bigasan ni Nena');
  await control('activate', { id: store.id });
  const base = `/v1/merchants/${store.id}`;
  const add = async (body: object) => {
    const res = await callApi(page, 'POST', `${base}/products`, body);
    expect(res.status, JSON.stringify(res.json)).toBeLessThan(300);
    return res.json as Product;
  };
  const rice = await add({ name: 'Bigas 5kg', basePriceCentavos: 15_000 });
  await add({
    name: 'Kape',
    basePriceCentavos: 5_000,
    variants: [
      { name: 'Small', priceCentavos: 5_000 },
      { name: 'Large', priceCentavos: 9_000 },
    ],
  });

  // Nothing about wholesale until the store turns it on.
  const link = (p: Page) =>
    p.getByRole('navigation', { name: 'Store menu' }).getByRole('link', { name: 'Wholesale' });
  await page.goto(`/s/${store.id}/wholesale`);
  await expect(page.getByText('You do not have access to this page').first()).toBeVisible();
  await page.goto(`/s/${store.id}/settings/ordering`);
  await expect(link(page)).toHaveCount(0);
  await page.getByRole('switch', { name: 'Sell wholesale' }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await link(page).click();
  await page.waitForURL('**/wholesale');

  const row = (name: string) => page.getByRole('row').filter({ hasText: name });
  const dialog = page.getByRole('dialog');
  const price = (n: number) => dialog.getByRole('group', { name: `Price ${n}` });
  const fill = async (n: number, quantity: string, amount: string) => {
    await price(n).getByLabel('Buys at least').fill(quantity);
    await price(n).getByLabel('Price for each').fill(amount);
  };
  const save = () => dialog.getByRole('button', { name: 'Save prices' }).click();

  await expect(row('Bigas')).toContainText('Not sold wholesale');
  await page.getByRole('button', { name: 'Set the wholesale prices of Bigas 5kg' }).click();
  await dialog.getByRole('switch', { name: 'Sell this product wholesale' }).click();
  await fill(1, '10', '150');
  await save();
  await expect(dialog).toContainText('Must be lower than the regular price.');
  await fill(1, '10', '140');
  await dialog.getByRole('button', { name: 'Add a price' }).click();
  await fill(2, '50', '145');
  await save();
  await expect(dialog).toContainText('Must be lower than the price for a smaller quantity.');
  await fill(2, '50', '135.50');
  await dialog.getByRole('switch', { name: 'Wholesale buyers only' }).click();
  await save();
  await expect(page.getByText('Wholesale prices of Bigas 5kg saved.')).toBeVisible();
  await expect(row('Bigas')).toContainText('10 or more: ₱140.00');
  await expect(row('Bigas')).toContainText('50 or more: ₱135.50');
  await expect(row('Bigas')).toContainText('Wholesale buyers only');

  // One variant with a price of its own.
  await page.getByRole('button', { name: 'Set the wholesale prices of Kape' }).click();
  await dialog.getByRole('switch', { name: 'Sell this product wholesale' }).click();
  await dialog.getByLabel('For', { exact: true }).click();
  await page.getByRole('option', { name: /^Large/ }).click();
  await fill(1, '5', '80');
  await save();
  await expect(row('Kape')).toContainText('Large');
  await expect(row('Kape')).toContainText('5 or more: ₱80.00');

  // Turned off, the prices wait for next time.
  await page.getByRole('button', { name: 'Set the wholesale prices of Kape' }).click();
  await dialog.getByRole('switch', { name: 'Sell this product wholesale' }).click();
  await save();
  await expect(row('Kape')).toContainText('Not sold wholesale');
  await page.getByLabel('Wholesale', { exact: true }).selectOption('on');
  await expect(row('Kape')).toHaveCount(0);
  await expect(row('Bigas')).toBeVisible();

  await page.getByRole('link', { name: 'Orders', exact: true }).last().click();
  await page.waitForURL('**/wholesale/orders');
  await expect(page.getByText('No wholesale orders yet.')).toBeVisible();
  await page.waitForTimeout(1_500);

  // Shows up by itself.
  const code = await control('wholesale-order', {
    id: store.id,
    product: rice.id,
    quantity: '10',
  });
  await expect(row(code)).toContainText('10 × Bigas 5kg', { timeout: 10_000 });
  await expect(row(code)).toContainText('Ready once you accept the order');
  const { items } = (await callApi(page, 'GET', `${base}/orders`))
    .json as CursorPage<MerchantOrder>;
  const order = items.find((o) => o.code === code);
  expect(order).toMatchObject({ type: 'wholesale', pricing: { subtotalCentavos: 140_000 } });
  const accepted = await callApi(page, 'POST', `${base}/orders/${order?.id}/accept`, {
    version: order?.version,
  });
  expect(accepted.status).toBe(200);
  const button = page.getByRole('button', {
    name: `Download the delivery receipt of order ${code}`,
  });
  const downloading = page.waitForEvent('download');
  await button.click({ timeout: 10_000 });
  expect((await downloading).suggestedFilename()).toBe(`delivery-receipt-${code}.pdf`);
  await page.getByLabel('Status').selectOption('new');
  await expect(page.getByText('No wholesale order has this status.')).toBeVisible();
  await page.getByLabel('Status').selectOption('active');
  await expect(row(code)).toBeVisible();

  // A cashier handles the orders, not the prices.
  const cashier = randomPhone();
  await addStaff(page, store.id, cashier, 'cashier');
  const counter = await newVisitor(browser);
  await signIn(counter, cashier);
  await counter.waitForURL(`**/s/${store.id}/**`);
  await link(counter).click();
  await counter.waitForURL('**/wholesale/orders');
  await expect(counter.getByRole('row').filter({ hasText: code })).toBeVisible();
  await expect(counter.getByRole('link', { name: 'Products and prices' })).toHaveCount(0);
});
