import type { Product } from '@ebalangay/shared';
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

test('an owner counts stock and sees every change, live in another tab too', async ({
  page,
  context,
  browser,
}) => {
  test.setTimeout(90_000);
  const phone = randomPhone();
  await page.goto('/login');
  await signIn(page, phone);
  const store = await createStore(page, phone, 'Tindahan ni Nena');
  await control('activate', { id: store.id });
  const add = async (body: object) => {
    const res = await callApi(page, 'POST', `/v1/merchants/${store.id}/products`, body);
    expect(res.status, JSON.stringify(res.json)).toBeLessThan(300);
    return res.json as Product;
  };
  await add({ name: 'Itlog', basePriceCentavos: 900, trackInventory: true, initialStock: 30 });
  await add({
    name: 'Kape',
    basePriceCentavos: 5_000,
    trackInventory: true,
    variants: [
      { name: 'Small', priceCentavos: 5_000, initialStock: 2 },
      { name: 'Large', priceCentavos: 7_000, initialStock: 20 },
    ],
  });
  await add({ name: 'Yelo', basePriceCentavos: 500 });

  await page.goto(`/s/${store.id}/inventory`);
  const row = (name: string) => page.getByRole('row').filter({ hasText: name });
  // The heading, Itlog and both sizes; what isn't counted is not listed.
  await expect(page.getByRole('row')).toHaveCount(4);
  await expect(row('Small')).toContainText('Low');

  const other = await context.newPage();
  await other.goto(`/s/${store.id}/inventory`);
  await other.waitForTimeout(1_500);

  const dialog = page.getByRole('dialog', { name: 'Itlog' });
  const stock = row('Itlog').getByRole('cell').nth(1);
  const fill = async (reason: string, count: string) => {
    await page.getByRole('button', { name: 'Update the stock of Itlog' }).click();
    await dialog.getByLabel('What happened?').click();
    await page.getByRole('option', { name: reason }).click();
    await dialog.getByLabel(/^How many/).fill(count);
  };
  const save = () => dialog.getByRole('button', { name: 'Save stock' }).click();

  await fill('Sold to a walk-in customer', '31');
  await save();
  await expect(dialog.getByRole('alert')).toContainText('more than what is in stock');
  await dialog.getByLabel(/^How many/).fill('6');
  await expect(dialog).toContainText('Stock after this: 24');
  await save();
  await expect(page.getByText('Stock of Itlog updated.')).toBeVisible();
  await expect(stock).toHaveText('24');
  await expect(
    other.getByRole('row').filter({ hasText: 'Itlog' }).getByRole('cell').nth(1),
  ).toHaveText('24', { timeout: 10_000 });
  await fill('Damaged or spoiled', '4');
  await save();
  await expect(stock).toHaveText('20');
  await fill('Correction after counting', '18');
  await save();
  await expect(stock).toHaveText('18');

  // A higher alert level marks it as low, and leaves the count alone.
  await page.getByRole('button', { name: /low-stock alert of Itlog/ }).click();
  await dialog.getByLabel('Alert me at').fill('18');
  await dialog.getByRole('button', { name: 'Save alert' }).click();
  await expect(stock).toHaveText('18Low');
  await page.getByLabel('Stock level').selectOption('low');
  await expect(page.getByRole('row')).toHaveCount(3);
  await page.getByLabel('Stock level').selectOption('');
  await page.getByRole('searchbox').fill('itlog');
  await expect(page.getByRole('row')).toHaveCount(2);

  // History of one product, then of all.
  await page.getByRole('link', { name: 'Stock history of Itlog' }).click();
  await page.waitForURL('**/inventory/movements?product=*');
  await expect(page.getByRole('row')).toHaveCount(5);
  await expect(page.getByRole('row').nth(1)).toContainText('−2');
  await expect(row('walk-in')).toContainText('−6');
  await page.getByRole('link', { name: 'Show all products' }).click();
  await expect(page.getByRole('row')).toHaveCount(7);

  await page.getByRole('link', { name: 'Daily report' }).click();
  await expect(row('Itlog').getByRole('cell')).toHaveText([
    'Itlog',
    ...['0', '18', '0', '6', '4', '30', '0', '0', '−2'],
  ]);
  // The store was made today, so there is no other day to open.
  await expect(page.getByRole('button', { name: 'Previous day' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Next day' })).toBeDisabled();

  // Kitchen staff count stock; cashiers can't open the page.
  const [cook, cashier] = [randomPhone(), randomPhone()];
  await addStaff(page, store.id, cook, 'kitchen');
  await addStaff(page, store.id, cashier, 'cashier');
  const kitchen = await newVisitor(browser);
  await signIn(kitchen, cook);
  await kitchen.waitForURL(`**/s/${store.id}/**`);
  await kitchen.goto(`/s/${store.id}/inventory`);
  await expect(kitchen.getByRole('button', { name: 'Update the stock of Itlog' })).toBeVisible();
  const counter = await newVisitor(browser);
  await signIn(counter, cashier);
  await counter.waitForURL(`**/s/${store.id}/**`);
  await counter.goto(`/s/${store.id}/inventory`);
  await expect(counter.getByRole('main')).toBeVisible();
  await expect(counter.getByRole('table')).toHaveCount(0);
});
