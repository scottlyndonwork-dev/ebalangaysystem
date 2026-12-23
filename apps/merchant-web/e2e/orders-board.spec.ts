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

const API = 'http://127.0.0.1:4100';

test('the order panel accepts, chats, marks ready, prints, rejects and cancels', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const phone = randomPhone();
  await page.goto('/login');
  await signIn(page, phone);
  const store = await createStore(page, phone, 'Kusina ni Ading');
  await control('activate', { id: store.id });
  const res = await callApi(page, 'POST', `/v1/merchants/${store.id}/products`, {
    name: 'Pancit canton',
    basePriceCentavos: 12_000,
  });
  const product = res.json as Product;
  const order = async (name: string) =>
    JSON.parse(
      await control('order', { id: store.id, product: product.id, quantity: '1', name }),
    ) as { id: string; code: string; customerToken: string };
  const first = await order('Jun');

  await page.goto(`/s/${store.id}/orders`);
  await page.locator('html[data-live-room="joined"]').waitFor();
  const column = (name: string) => page.getByRole('region', { name });
  await column('New')
    .getByRole('button', { name: `Open order ${first.code}` })
    .click();
  const panel = page.getByRole('dialog', { name: `Order ${first.code}` });
  await expect(panel).toContainText('Pancit canton');
  await expect(panel).toContainText('First order at your store');
  await expect(panel).toContainText('Cash on delivery');

  // Accept with the suggested prep time.
  await panel.getByRole('button', { name: 'Accept' }).click();
  const accept = page.getByRole('dialog', { name: `Accept order ${first.code}` });
  await expect(accept.getByText('Suggested: 20 min, your usual prep time.')).toBeVisible();
  await expect(accept.getByLabel('Prep time in minutes')).toHaveValue('20');
  await accept.getByRole('button', { name: 'Accept' }).click();
  await expect(panel.getByRole('status')).toHaveText(`Order ${first.code} accepted.`);
  await expect(panel).toContainText('Confirmed by store, by your store');

  // The customer writes; the message arrives without a reload.
  const sent = await fetch(`${API}/v1/orders/${first.id}/chat`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${first.customerToken}`,
      'content-type': 'application/json',
      'x-app-platform': 'customer',
    },
    body: JSON.stringify({ channel: 'merchant', body: 'Walay sibuyas palihug' }),
  });
  expect(sent.status).toBe(201);
  await expect(panel.getByText('Walay sibuyas palihug')).toBeVisible({ timeout: 3_000 });
  await panel.getByLabel('Message to the customer').fill('Sige, noted!');
  await panel.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(panel.getByText('Sige, noted!')).toBeVisible();

  await panel.getByRole('button', { name: 'Mark ready' }).click();
  await expect(panel.getByRole('status')).toHaveText(`Order ${first.code} marked ready.`);
  await expect(panel).toContainText('Ready for pickup, by your store');
  await page.keyboard.press('Escape');
  await expect(
    column('Ready').getByRole('button', { name: `Open order ${first.code}` }),
  ).toBeVisible();

  // The kitchen ticket shows the items, without prices.
  const ticket = await page.context().newPage();
  await ticket.addInitScript(() => {
    window.print = () => undefined;
  });
  await ticket.goto(`/ticket/${store.id}/${first.id}`);
  await expect(ticket.getByRole('heading', { name: first.code })).toBeVisible();
  await expect(ticket.getByRole('table')).toContainText('Pancit canton');
  await expect(ticket.locator('main')).not.toContainText('₱');
  await ticket.close();

  // Reject one new order, cancel another after accepting it.
  const second = await order('Lito');
  const third = await order('Nena');
  const open = async (code: string) => {
    await page.getByRole('button', { name: `Open order ${code}` }).click();
    return page.getByRole('dialog', { name: `Order ${code}` });
  };
  let p = await open(second.code);
  await p.getByRole('button', { name: 'Reject' }).click();
  const reject = page.getByRole('dialog', { name: `Reject order ${second.code}?` });
  await reject.getByRole('button', { name: 'Reject' }).click();
  await expect(p).toContainText('Cancelled, by your store: Too busy right now');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: `Open order ${second.code}` })).toHaveCount(0);

  p = await open(third.code);
  await p.getByRole('button', { name: 'Accept' }).click();
  await page
    .getByRole('dialog', { name: `Accept order ${third.code}` })
    .getByRole('button', { name: 'Accept' })
    .click();
  await p.getByRole('button', { name: 'Cancel order' }).click();
  const cancel = page.getByRole('dialog', { name: `Cancel order ${third.code}?` });
  await cancel.getByLabel('Reason').click();
  await page.getByRole('option', { name: 'Other reason' }).click();
  await cancel.getByLabel('Tell the customer why').fill('Nasunog ang kalan');
  await cancel.getByRole('button', { name: 'Cancel order' }).click();
  await expect(p).toContainText('Cancelled, by your store: Nasunog ang kalan');
});
