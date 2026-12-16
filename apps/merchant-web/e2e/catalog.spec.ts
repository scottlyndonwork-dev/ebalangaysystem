import type { Product, ProductCategory } from '@ebalangay/shared';
import type { Page } from '@playwright/test';
import { callApi, control, createStore, expect, randomPhone, signIn, test } from './helpers';

async function openStore(page: Page, name: string) {
  const phone = randomPhone();
  await page.goto('/login');
  await signIn(page, phone);
  const store = await createStore(page, phone, name);
  await control('activate', { id: store.id });
  const post = async <T>(path: string, body: object): Promise<T> => {
    const res = await callApi(page, 'POST', `/v1/merchants/${store.id}${path}`, body);
    expect(res.status, JSON.stringify(res.json)).toBeLessThan(300);
    return res.json as T;
  };
  return { id: store.id, post };
}

test('an owner finds, reprices and changes products', async ({ page, context }) => {
  const store = await openStore(page, 'Kusina ni Nena');
  const meals = await store.post<ProductCategory>('/categories', { name: 'Meals' });
  await store.post('/categories', { name: 'Drinks' });
  const adobo = await store.post<Product>('/products', {
    name: 'Adobo',
    basePriceCentavos: 12_000,
    categoryId: meals.id,
    trackInventory: true,
    initialStock: 3,
  });
  await store.post('/products', { name: 'Sinigang', basePriceCentavos: 15_000 });
  await store.post('/products', {
    name: 'Milk tea',
    basePriceCentavos: 9_000,
    variants: [
      { name: 'Regular', priceCentavos: 9_000 },
      { name: 'Large', priceCentavos: 12_000 },
    ],
  });

  await page.goto(`/s/${store.id}/catalog`);
  const row = (name: string) => page.getByRole('row').filter({ hasText: name });
  await expect(page.getByRole('row')).toHaveCount(4);
  await expect(row('Adobo')).toContainText('Meals');
  await expect(row('Adobo')).toContainText('Low');
  await expect(row('Milk tea')).toContainText('₱90.00 – ₱120.00');

  // Price: Escape leaves it, Enter saves it.
  const price = row('Adobo').getByRole('button', { name: /Change the price/ });
  const box = page.getByLabel('New price of Adobo');
  await price.click();
  await box.fill('1');
  await box.press('Escape');
  await expect(price).toHaveText('₱120.00');
  await expect(price).toBeFocused();
  await price.click();
  await box.fill('135.50');
  await box.press('Enter');
  await expect(price).toHaveText('₱135.50');
  const onSale = row('Sinigang').getByRole('switch');
  await onSale.click();
  await expect(onSale).toBeEnabled();
  await expect(onSale).not.toBeChecked();
  await page.reload();
  await expect(price).toHaveText('₱135.50');
  await expect(onSale).not.toBeChecked();

  // Stock changed in another tab shows up here by itself.
  const other = await context.newPage();
  await other.goto(`/s/${store.id}/dashboard`);
  await page.waitForTimeout(1_500);
  await callApi(other, 'POST', `/v1/merchants/${store.id}/products/${adobo.id}/stock`, {
    mode: 'set',
    quantity: 47,
    reason: 'restock',
  });
  await expect(row('Adobo')).toContainText('47', { timeout: 10_000 });

  // Search and filters.
  await page.getByRole('searchbox').fill('sini ');
  await expect(page.getByRole('row')).toHaveCount(2);
  await page.getByRole('searchbox').fill('');
  await expect(page.getByRole('row')).toHaveCount(4);
  await page.getByLabel('Status').selectOption('inactive');
  await expect(page.getByRole('row')).toHaveCount(2);
  await page.getByLabel('Status').selectOption('');
  await page.getByRole('button', { name: 'Sort by Price' }).click();
  await expect(page.getByRole('row').nth(1)).toContainText('Milk tea');

  // Several at once.
  const bar = page.getByRole('group', { name: 'Change several products' });
  await expect(bar.getByRole('button', { name: 'Archive' })).toBeDisabled();
  await page.getByLabel('Select Milk tea').click();
  await page.getByLabel('Select Sinigang').click();
  await expect(bar).toContainText('2 products selected');
  await bar.getByRole('button', { name: 'Move to category' }).click();
  await page.getByRole('combobox', { name: 'Category' }).click();
  await page.getByRole('option', { name: 'Drinks' }).click();
  await page.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(row('Milk tea')).toContainText('Drinks');
  await expect(row('Sinigang')).toContainText('Drinks');

  await page.getByLabel('Select Sinigang').click();
  await bar.getByRole('button', { name: 'Archive' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Archive' }).click();
  await expect(page.getByText('1 product changed.')).toBeVisible();
  await expect(row('Sinigang')).toHaveCount(0);
  await page.getByLabel('Status').selectOption('archived');
  await expect(row('Sinigang').getByRole('switch')).toBeDisabled();
  await page.getByLabel('Select Sinigang').click();
  await bar.getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByText('No products match')).toBeVisible();
  await page.getByLabel('Status').selectOption('');
  await expect(row('Sinigang')).toBeVisible();
});

test('an owner arranges categories by mouse and by keyboard', async ({ page }) => {
  const store = await openStore(page, 'Tindahan ni Berto');
  await page.goto(`/s/${store.id}/catalog/categories`);
  await expect(page.getByText('No categories yet.')).toBeVisible();
  const add = async (name: string) => {
    await page.getByRole('button', { name: 'Add category' }).click();
    await page.getByRole('dialog').getByLabel('Name').fill(name);
    await page.getByRole('button', { name: 'Save category' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: `Move ${name}` })).toBeVisible();
  };
  for (const name of ['Meals', 'Drinks', 'Sweets']) await add(name);
  for (const name of ['Hot', 'Cold']) {
    await page.getByRole('button', { name: 'Add a subcategory to Drinks' }).click();
    await page.getByRole('dialog').getByLabel('Name').fill(name);
    await page.getByRole('button', { name: 'Save category' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: `Move ${name}` })).toBeVisible();
  }
  const order = () =>
    page
      .getByRole('button', { name: /^Move / })
      .evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')?.replace('Move ', '')));
  expect(await order()).toEqual(['Meals', 'Drinks', 'Hot', 'Cold', 'Sweets']);

  // Keyboard: pick up, two up, drop.
  const saved = () =>
    page.waitForResponse((r) => r.url().includes('/categories/order') && r.status() === 204);
  let done = saved();
  await page.getByRole('button', { name: 'Move Sweets' }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByText('Picked up Sweets.')).toBeAttached();
  // The list measures itself first; nobody presses the next key within milliseconds.
  await page.waitForTimeout(300);
  await page.keyboard.press('ArrowUp');
  await expect(page.getByText('Sweets is now at place 2 of 3.')).toBeAttached();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByText('Sweets is now at place 1 of 3.')).toBeAttached();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByText('Sweets is now at place 2 of 3.')).toBeAttached();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByText('Sweets is now at place 1 of 3.')).toBeAttached();
  await page.keyboard.press('Space');
  await done;
  await expect.poll(order).toEqual(['Sweets', 'Meals', 'Drinks', 'Hot', 'Cold']);

  // Mouse: a subcategory below its neighbour.
  await page.waitForLoadState('networkidle');
  const from = await page.getByRole('button', { name: 'Move Hot' }).boundingBox();
  const to = await page.getByRole('button', { name: 'Move Cold' }).boundingBox();
  if (!from || !to) throw new Error('handles not on screen');
  done = saved();
  await page.mouse.move(from.x + 10, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(to.x + 10, to.y + 16, { steps: 8 });
  await page.mouse.up();
  await done;
  await expect.poll(order).toEqual(['Sweets', 'Meals', 'Drinks', 'Cold', 'Hot']);
  await page.reload();
  await expect.poll(order).toEqual(['Sweets', 'Meals', 'Drinks', 'Cold', 'Hot']);

  // Deleting the main category keeps its subcategories.
  await page.getByRole('button', { name: 'Delete Drinks' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('button', { name: 'Move Drinks' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add a subcategory to Cold' })).toBeVisible();
});
