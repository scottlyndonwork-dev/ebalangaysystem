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

/** A wide photo, drawn by the browser itself. */
async function photo(page: Page, name: string, color: string) {
  const data = await page.evaluate((fill) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 800;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = fill;
      ctx.fillRect(0, 0, 1200, 800);
    }
    return canvas.toDataURL('image/png').split(',')[1] ?? '';
  }, color);
  return { name, mimeType: 'image/png', buffer: Buffer.from(data, 'base64') };
}

test('an owner adds a product with photos, variants and choices, and edits it', async ({
  page,
  context,
}) => {
  const store = await openStore(page, 'Kapehan ni Lito');
  await store.post('/categories', { name: 'Drinks' });
  await page.goto(`/s/${store.id}/catalog`);
  await page.getByRole('link', { name: 'Add product' }).click();
  await page.waitForURL('**/catalog/new');
  await page.waitForLoadState('networkidle');

  // Nothing filled in yet: it says what is missing and stays.
  const add = page.getByRole('button', { name: 'Add product' });
  await add.click();
  await expect(page.getByText('Enter a name.')).toBeVisible();
  await expect(page.getByText('Enter a price.')).toBeVisible();

  // Two photos, cropped one after the other.
  const files = page.getByTestId('photo-files');
  await files.setInputFiles([
    await photo(page, 'a.png', '#0a7'),
    await photo(page, 'b.png', '#e50'),
  ]);
  const use = page.getByRole('button', { name: 'Use photo' });
  await use.click();
  await expect(page.getByText('1 of 10 photos')).toBeAttached();
  await page.getByRole('button', { name: 'Whole photo' }).click();
  await use.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('2 of 10 photos')).toBeVisible();

  await page.getByLabel('Product name').fill('Iced coffee');
  await page.getByRole('combobox', { name: 'Category' }).click();
  await page.getByRole('option', { name: 'Drinks' }).click();
  await page.getByLabel('Vegetarian').click();
  await page.getByLabel('Count stock').click();

  // AI only suggests; the text is used after a look.
  await page.getByRole('button', { name: 'Generate with AI' }).click();
  await page.getByLabel('What should it mention?').fill('local beans');
  await page.getByRole('button', { name: 'Write description' }).click();
  await expect(page.getByLabel('Suggested description')).toHaveValue(/Iced coffee.*local beans/);
  await page.getByRole('button', { name: 'Use this text' }).click();
  await expect(page.getByLabel('Description', { exact: false }).first()).toHaveValue(/local beans/);

  const variant = (n: number) => page.getByRole('group', { name: `Variant ${n}` });
  for (const [n, name, price, stock] of [
    [1, 'Small', '50', '10'],
    [2, 'Large', '80.50', '4'],
  ] as const) {
    await page.getByRole('button', { name: 'Add variant' }).click();
    await variant(n).getByLabel('Variant name').fill(name);
    await variant(n).getByLabel('Price').fill(price);
    await variant(n).getByLabel('Stock now').fill(stock);
  }
  await page.getByRole('button', { name: 'Add choice' }).click();
  const choice = page.getByRole('group', { name: 'Choice 1' });
  await choice.getByLabel('What the customer chooses').fill('Sugar');
  await choice.getByLabel('The customer must choose').click();
  await choice.getByLabel('Pick at least').fill('2');
  await choice.getByLabel('Pick at most').fill('1');
  await choice.getByLabel('Option name').fill('Less sugar');
  await add.click();
  await expect(choice.getByText('This must not be lower')).toBeVisible();
  await choice.getByLabel('Pick at least').fill('1');
  await add.click();

  // Saved: the same editor, now for this product.
  await page.waitForURL('**/catalog/products/*');
  await expect(page.getByRole('heading', { level: 1, name: 'Iced coffee' })).toBeVisible();
  const path = `/v1/merchants/${store.id}/products/${page.url().split('/').pop() ?? ''}`;
  const product = async () => (await callApi(page, 'GET', path)).json as Product;
  const made = await product();
  expect(made).toMatchObject({ basePriceCentavos: 5_000, dietaryTags: ['vegetarian'] });
  expect(made.images).toHaveLength(2);
  expect(made.variants.map((v) => [v.name, v.priceCentavos, v.stock?.quantity])).toEqual([
    ['Small', 5_000, 10],
    ['Large', 8_050, 4],
  ]);
  expect(made.modifierGroups).toMatchObject([
    { name: 'Sugar', minSelect: 1, maxSelect: 1, options: [{ name: 'Less sugar' }] },
  ]);

  // Second photo becomes the main one, by keyboard.
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Move Photo 2' }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByText('Picked up Photo 2.')).toBeAttached();
  await page.waitForTimeout(300);
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByText('Photo 2 is now at place 1 of 2.')).toBeAttached();
  await page.keyboard.press('Space');
  await expect
    .poll(async () => (await product()).images.map((i) => i.id))
    .toEqual(made.images.map((i) => i.id).reverse());

  // Saving right after photo changes works, and a new variant gets its own stock.
  const save = page.getByRole('button', { name: 'Save product' });
  await page.getByRole('button', { name: 'Add variant' }).click();
  await variant(3).getByLabel('Variant name').fill('Jumbo');
  await variant(3).getByLabel('Price').fill('120');
  await variant(3).getByLabel('Stock now').fill('6');
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(variant(3).getByText('In stock')).toBeVisible();
  expect((await product()).variants.map((v) => v.stock?.quantity)).toEqual([10, 4, 6]);

  // Saving again must not add Jumbo twice; removing a photo leaves one.
  await page.getByLabel('Old price').fill('60');
  await save.click();
  await expect.poll(async () => (await product()).compareAtPriceCentavos).toBe(6_000);
  expect((await product()).variants).toHaveLength(3);
  await page.getByRole('button', { name: 'Delete Photo 2' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('1 of 10 photos')).toBeVisible();

  // Someone else changed it meanwhile: nothing is overwritten, not even after adding a photo.
  const other = await context.newPage();
  await other.goto(`/s/${store.id}/dashboard`);
  const { version } = await product();
  await callApi(other, 'PATCH', path, { version, name: 'Cold brew' });
  await files.setInputFiles([await photo(page, 'c.png', '#05e')]);
  await use.click();
  await expect(page.getByText('2 of 10 photos')).toBeVisible();
  await page.getByLabel('Product name').fill('Overwritten');
  await save.click();
  await expect(page.getByText('changed by someone else')).toBeVisible();
  expect((await product()).name).toBe('Cold brew');

  await page.getByRole('link', { name: 'Back to products' }).click();
  await page.getByRole('link', { name: 'Cold brew' }).click();
  await expect(page.getByLabel('Product name')).toHaveValue('Cold brew');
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
