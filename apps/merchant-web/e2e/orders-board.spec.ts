import type { Product } from '@ebalangay/shared';
import { callApi, control, createStore, expect, randomPhone, signIn, test } from './helpers';

test('an order placed through the API rings and shows on the board within a second', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.context().grantPermissions(['notifications']);
  const phone = randomPhone();
  await page.goto('/login');
  await signIn(page, phone);
  const store = await createStore(page, phone, 'Karinderya ni Lola');
  await control('activate', { id: store.id });
  const res = await callApi(page, 'POST', `/v1/merchants/${store.id}/products`, {
    name: 'Adobo rice',
    basePriceCentavos: 9_500,
  });
  expect(res.status, JSON.stringify(res.json)).toBeLessThan(300);
  const product = res.json as Product;

  await page.goto(`/s/${store.id}/orders`);
  const column = (name: string) => page.getByRole('region', { name });
  await expect(column('New')).toContainText('Nothing here');
  await page.getByRole('button', { name: 'Turn on alerts' }).click();
  await expect(page.getByText('Alerts on')).toBeVisible();
  await page.locator('html[data-live-room="joined"]').waitFor();
  const chimes = () =>
    page.evaluate(() => Number(document.documentElement.dataset.orderChimes ?? 0));
  expect(await chimes()).toBe(0);

  const placed = JSON.parse(
    await control('order', { id: store.id, product: product.id, quantity: '2', name: 'Maria' }),
  ) as { code: string };
  const started = Date.now();
  const card = column('New').getByRole('button', { name: `Open order ${placed.code}` });
  await expect(card).toBeVisible({ timeout: 1_000 });
  expect(Date.now() - started).toBeLessThan(1_000);
  await expect.poll(chimes, { timeout: 1_000 }).toBe(1);
  await expect(card).toContainText('Maria');
  await expect(card).toContainText('2 items');
  await expect(card).toContainText('Cash on delivery');

  // After a reload the order is still there, from the server.
  await page.reload();
  await expect(
    column('New').getByRole('button', { name: `Open order ${placed.code}` }),
  ).toBeVisible();
});
