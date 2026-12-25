import type { Product } from '@ebalangay/shared';
import { callApi, control, createStore, expect, randomPhone, signIn, test } from './helpers';

/** Manila date and time a couple of minutes ago, as the date and time inputs take them. */
function manilaJustNow(): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(Date.now() - 2 * 60_000));
  const v = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return { date: `${v('year')}-${v('month')}-${v('day')}`, time: `${v('hour')}:${v('minute')}` };
}

test('ads: create a draft aimed at a barangay, launch, see a paid tap and an order, edit, end', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const phone = randomPhone();
  await page.goto('/login');
  await signIn(page, phone);
  const store = await createStore(page, phone, 'Lechon ni Dodong');
  await control('activate', { id: store.id });
  await control('ad', { id: store.id, fund: '50000' });
  const product = (
    await callApi(page, 'POST', `/v1/merchants/${store.id}/products`, {
      name: 'Lechon kawali',
      basePriceCentavos: 25_000,
    })
  ).json as Product;

  await page.goto(`/s/${store.id}/promotions/ads`);
  await expect(page.getByText('No ads yet.', { exact: false })).toBeVisible();
  await expect(page.getByText('Store balance: ₱500.00')).toBeVisible();
  await page.getByRole('link', { name: 'New ad' }).click();
  await expect(page.getByRole('heading', { name: 'New ad' })).toBeVisible();

  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText('Give the ad a name of 3 to 80 characters.')).toBeVisible();
  await page.getByLabel('Name', { exact: true }).fill('Lechon week');
  await page.getByLabel('Headline').fill('Crispy lechon near you');
  await page.getByLabel('Price per tap').fill('4');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText('The price per tap must be at least ₱5.00.')).toBeVisible();
  await page.getByLabel('Price per tap').fill('10');
  await expect(page.getByText('Enough for about 10 paid taps.')).toBeVisible();
  await page.getByRole('radio', { name: /Top of search/ }).check();
  await page.getByRole('checkbox', { name: 'Libertad' }).check();
  const now = manilaJustNow();
  await page.getByLabel('Start date').fill(now.date);
  await page.getByLabel('Start time').fill(now.time);
  await page.getByRole('button', { name: 'Save draft' }).click();

  await expect(page.getByRole('status')).toHaveText(
    'Ad saved as a draft. Launch it when you are ready.',
  );
  await expect(page.getByRole('heading', { name: 'Lechon week' })).toBeVisible();
  await expect(page.getByText('Draft', { exact: true })).toBeVisible();
  await expect(page.getByText('Top of search').first()).toBeVisible();
  await page.getByRole('button', { name: 'Launch Lechon week' }).click();
  await expect(page.getByRole('status')).toHaveText('Lechon week is running.');

  await control('ad', {
    id: store.id,
    placement: 'search_top',
    barangay: 'Libertad',
    product: product.id,
  });
  await page.reload();
  const stats = page.getByRole('region', { name: 'Performance' });
  await expect(stats).toContainText('1 paid');
  await expect(stats).toContainText('Within 24 hours of a tap');
  await expect(stats).not.toContainText('No orders yet');
  // Spent, cost per order (one order) and today's row in the chart's table.
  await expect(stats.getByText('₱10.00')).toHaveCount(3);
  await expect(page.getByRole('table', { name: 'Views, taps and orders per day' })).toBeAttached();

  await page.getByRole('button', { name: 'Pause Lechon week' }).click();
  await expect(page.getByRole('status')).toHaveText('Lechon week is paused.');
  await expect(page.getByText('Paused by you')).toBeVisible();
  await page.getByRole('link', { name: 'Edit Lechon week' }).click();
  await expect(page.getByRole('radio', { name: /Top of search/ })).toBeDisabled();
  await expect(page.getByLabel('Start date')).toBeDisabled();
  await page.getByLabel('Total budget').fill('200');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('status')).toHaveText('Changes saved.');

  await page.getByRole('link', { name: 'All ads' }).click();
  const row = page.getByRole('row', { name: /Lechon week/ });
  await expect(row).toContainText('₱10.00 of ₱200.00');
  await row.getByRole('button', { name: 'End Lechon week' }).click();
  await page
    .getByRole('dialog', { name: 'End Lechon week?' })
    .getByRole('button', { name: 'End' })
    .click();
  await expect(page.getByRole('status')).toHaveText('Lechon week has ended.');
  await expect(row).toContainText('Ended');
});
