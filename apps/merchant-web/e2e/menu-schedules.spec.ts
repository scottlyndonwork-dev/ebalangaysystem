import type { MenuSchedule, Product, ProductCategory } from '@ebalangay/shared';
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

test('an owner plans the week and sees what customers see at 8 AM', async ({
  page,
  context,
  browser,
}) => {
  test.setTimeout(90_000);
  const phone = randomPhone();
  await page.goto('/login');
  await signIn(page, phone);
  const store = await createStore(page, phone, 'Kusina ni Nena');
  await control('activate', { id: store.id });
  const base = `/v1/merchants/${store.id}`;
  const add = async <T>(path: string, body: object) => {
    const res = await callApi(page, 'POST', `${base}/${path}`, body);
    expect(res.status, JSON.stringify(res.json)).toBeLessThan(300);
    return res.json as T;
  };
  const meals = await add<ProductCategory>('categories', { name: 'Meals' });
  const rice = await add<ProductCategory>('categories', { name: 'Rice meals', parentId: meals.id });
  await add<Product>('products', {
    name: 'Adobo',
    basePriceCentavos: 9_000,
    categoryId: rice.id,
  });
  await add<Product>('products', { name: 'Tapsilog', basePriceCentavos: 8_000 });
  await add<Product>('products', { name: 'Kape', basePriceCentavos: 3_000 });

  await page.goto(`/s/${store.id}/menu-schedules`);
  await expect(page.getByText('No windows yet')).toBeVisible();
  const other = await context.newPage();
  await other.goto(`/s/${store.id}/menu-schedules`);
  await other.waitForTimeout(1_500);

  const dialog = page.getByRole('dialog');
  const save = () => dialog.getByRole('button', { name: 'Save window' }).click();
  const block = (name: string) => page.getByRole('button', { name: new RegExp(`^${name}, `) });

  // Lunch, every day, for a main category: its subcategory comes along.
  await page.getByRole('button', { name: 'Add a window' }).click();
  await save();
  await expect(dialog.getByRole('alert')).toHaveCount(4);
  await dialog.getByRole('button', { name: 'Lunch' }).click();
  await expect(dialog.getByLabel('Starts')).toHaveValue('10:00');
  await dialog.getByLabel('Meals', { exact: true }).click();
  await expect(dialog.getByLabel('Rice meals')).toBeChecked();
  await expect(dialog.getByLabel('Rice meals')).toBeDisabled();
  await save();
  await expect(dialog).toHaveCount(0);
  await expect(block('Lunch')).toHaveCount(7);
  await expect(
    other.getByRole('list', { name: 'Menu windows' }).getByRole('listitem'),
  ).toContainText('Every day', { timeout: 10_000 });

  // Breakfast from a click on Monday, 6 AM, for one product.
  await page.locator('[data-day="1"]').click({ position: { x: 20, y: 40 } });
  await expect(dialog.getByLabel('Starts')).toHaveValue('06:00');
  await expect(dialog.getByLabel('Monday')).toBeChecked();
  await expect(dialog.getByLabel('Tuesday')).not.toBeChecked();
  await dialog.getByLabel('Name').fill('Breakfast');
  await dialog.getByLabel('Ends').fill('10:00');
  await dialog.getByLabel('Single products').fill('taps');
  await dialog.getByLabel('Single products').press('Enter');
  await dialog.getByRole('button', { name: 'Add Tapsilog' }).click();
  await save();
  await expect(block('Breakfast')).toHaveCount(1);

  // The preview, which starts at the present moment.
  const preview = page.getByRole('region', { name: 'What customers see' });
  const at = async (day: string, time: string) => {
    await page.getByLabel('Day', { exact: true }).click();
    await page.getByRole('option', { name: day }).click();
    await page.getByLabel('Time', { exact: true }).fill(time);
  };
  const shown = preview.getByRole('listitem');
  await at('Monday', '08:00');
  await expect(shown).toHaveText([/Tapsilog/, /Kape/]);
  await at('Monday', '12:00');
  await expect(shown).toHaveText([/Adobo/, /Kape/]);
  await at('Tuesday', '08:00');
  await expect(shown).toHaveText([/Kape/]);

  // The same window on two days, then off, then gone.
  await block('Breakfast').click();
  await dialog.getByLabel('Tuesday').click();
  await save();
  await expect(block('Breakfast')).toHaveCount(2);
  await expect(shown).toHaveText([/Tapsilog/, /Kape/]);
  await page.getByRole('button', { name: 'Change Breakfast' }).click();
  await dialog.getByLabel('Use this window').click();
  await save();
  await expect(page.getByRole('button', { name: /^Breakfast, .*, Off$/ })).toHaveCount(2);
  await at('Wednesday', '20:00');
  await expect(shown).toHaveText([/Tapsilog/, /Kape/]);

  // Someone else saved first: nothing is lost, and the owner is told.
  await block('Lunch').first().click();
  await expect(dialog).toBeVisible();
  const list = await callApi(page, 'GET', `${base}/menu-schedules?limit=100`);
  const lunch = (list.json as { items: MenuSchedule[] }).items.filter((s) => s.name === 'Lunch');
  const taken = await callApi(page, 'PUT', `${base}/menu-schedules/window`, {
    replaces: lunch.map((s) => s.id),
    window: {
      name: 'Tanghalian',
      days: [1],
      startTime: '11:00',
      endTime: '14:00',
      categoryIds: [meals.id],
    },
  });
  expect(taken.status).toBe(200);
  await save();
  await expect(dialog.getByRole('alert')).toContainText('changed by someone else');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(block('Tanghalian')).toHaveCount(1);
  await expect(block('Lunch')).toHaveCount(0);

  await page.getByRole('button', { name: 'Delete Breakfast' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(block('Breakfast')).toHaveCount(0);

  // Cashiers can't open the page.
  const cashier = randomPhone();
  await addStaff(page, store.id, cashier, 'cashier');
  const counter = await newVisitor(browser);
  await signIn(counter, cashier);
  await counter.waitForURL(`**/s/${store.id}/**`);
  await counter.goto(`/s/${store.id}/menu-schedules`);
  await expect(counter.getByRole('main')).toBeVisible();
  await expect(counter.getByRole('button', { name: 'Add a window' })).toHaveCount(0);
});
