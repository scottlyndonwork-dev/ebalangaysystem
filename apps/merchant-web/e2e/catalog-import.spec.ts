import { readFile } from 'node:fs/promises';
import type { Download, Page } from '@playwright/test';
import { callApi, control, createStore, expect, randomPhone, signIn, test } from './helpers';

const text = async (download: Download) => readFile(await download.path(), 'utf8');

async function downloadOf(page: Page, click: () => Promise<void>): Promise<Download> {
  const [download] = await Promise.all([page.waitForEvent('download'), click()]);
  return download;
}

test('an owner imports 200 products, sees the 3 bad rows, and exports the catalog', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const phone = randomPhone();
  await page.goto('/login');
  await signIn(page, phone);
  const store = await createStore(page, phone, 'Sari-sari ni Lita');
  await control('activate', { id: store.id });
  const made = await callApi(page, 'POST', `/v1/merchants/${store.id}/products`, {
    name: 'Old name',
    basePriceCentavos: 5_000,
    sku: 'P-001',
  });
  expect(made.status).toBe(201);

  // 200 good rows (P-001 updates the product above) and 3 bad ones, on lines 12, 102 and 152.
  const rows: string[] = [];
  for (let i = 1; i <= 200; i++) {
    const sku = `P-${String(i).padStart(3, '0')}`;
    const category = i % 2 ? 'Meals > Rice meals' : 'Drinks';
    rows.push(`Product ${i},${50 + i}.50,${sku},${category},"Good, fresh",halal|no_pork`);
  }
  rows.splice(10, 0, 'Bad price,abc,BAD-1,Drinks,,');
  rows.splice(100, 0, ',20,BAD-2,Drinks,,');
  rows.splice(150, 0, 'Bad tag,20,BAD-3,Drinks,,keto');
  const csv = ['name,price,sku,category,description,dietary_tags', ...rows].join('\r\n');

  await page.goto(`/s/${store.id}/catalog`);
  await page.getByRole('link', { name: 'Import and export' }).click();
  await expect(
    page.getByRole('heading', { name: 'Add or update products from a file' }),
  ).toBeVisible();

  const template = await downloadOf(page, () =>
    page.getByRole('button', { name: 'Download template' }).click(),
  );
  expect(template.suggestedFilename()).toBe('catalog-template.csv');
  expect((await text(template)).split('\r\n')[0]).toBe(
    '﻿name,price,sku,category,description,compare_at_price,available,is_key,featured,dietary_tags,track_inventory,stock',
  );

  const chooser = page.getByLabel('Choose CSV file');
  await chooser.setInputFiles({
    name: 'menu.xlsx',
    mimeType: 'text/plain',
    buffer: Buffer.from('x'),
  });
  await expect(page.getByText('Choose a .csv file.', { exact: false })).toBeVisible();

  await chooser.setInputFiles({ name: 'menu.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(page.getByRole('heading', { name: 'Check of menu.csv' })).toBeVisible();
  const stat = (label: string) =>
    page
      .locator('dl > div')
      .filter({ has: page.locator('dt').getByText(label, { exact: true }) })
      .locator('dd');
  await expect(stat('New products')).toHaveText('199');
  await expect(stat('Products to update')).toHaveText('1');
  await expect(stat('New categories')).toHaveText('3');
  await expect(stat('Rows with problems')).toHaveText('3');

  const problems = page.getByRole('table').getByRole('row');
  await expect(problems).toHaveCount(4);
  await expect(problems.nth(1)).toContainText('12');
  await expect(problems.nth(1)).toContainText('price');
  await expect(problems.nth(1)).toContainText('Use a peso amount like 120 or 120.50.');
  await expect(problems.nth(2)).toContainText('102');
  await expect(problems.nth(2)).toContainText('Needed for a new product.');
  await expect(problems.nth(3)).toContainText('152');
  await expect(problems.nth(3)).toContainText('Unknown tag(s): keto.');
  // Checking wrote nothing.
  const count = async () => {
    const res = await callApi(page, 'GET', `/v1/merchants/${store.id}/products?limit=100`);
    return (res.json as { items: unknown[] }).items.length;
  };
  expect(await count()).toBe(1);

  await page.getByRole('button', { name: 'Import 200 good rows, skip the rest' }).click();
  await expect(page.getByRole('heading', { name: 'Import finished' })).toBeVisible({
    timeout: 60_000,
  });
  await expect(stat('Products added')).toHaveText('199');
  await expect(stat('Products updated')).toHaveText('1');
  await expect(stat('Rows skipped')).toHaveText('3');

  const exported = await downloadOf(page, () =>
    page.getByRole('button', { name: 'Download catalog' }).click(),
  );
  expect(exported.suggestedFilename()).toMatch(/^catalog-\d{4}-\d{2}-\d{2}\.csv$/);
  const lines = (await text(exported)).trim().split('\r\n');
  expect(lines).toHaveLength(201);
  expect(lines.find((l) => l.includes(',P-001,'))).toMatch(
    /^Product 1,51\.50,P-001,Meals > Rice meals,"Good, fresh",/,
  );
  expect(lines.some((l) => l.includes('BAD-'))).toBe(false);

  await page.getByRole('link', { name: 'See products' }).click();
  await expect(page.getByRole('link', { name: 'Product 1', exact: true })).toBeVisible();
});
