/**
 * Phase 3C acceptance: an order placed from the API shows on the board within 1 second with sound;
 * accepting it updates the customer view live. The customer side uses the same socket client and
 * cache-key mapping as the customer app, then reads the order back over REST like its screen does.
 */
import { createSocket, keysForEvent, queryKeys } from '@ebalangay/api-client';
import {
  type Product,
  type RoomAck,
  Rooms,
  SocketCommand,
  SocketEvent,
  type SocketEventPayload,
} from '@ebalangay/shared';
import { callApi, control, createStore, expect, randomPhone, signIn, test } from './helpers';

const API = 'http://127.0.0.1:4100';

test('a new order rings on the board within a second and accepting it reaches the customer live', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.context().grantPermissions(['notifications']);
  const phone = randomPhone();
  await page.goto('/login');
  await signIn(page, phone);
  const store = await createStore(page, phone, 'Sinugbahan sa Libertad');
  await control('activate', { id: store.id });
  const res = await callApi(page, 'POST', `/v1/merchants/${store.id}/products`, {
    name: 'Inihaw na liempo',
    basePriceCentavos: 18_000,
  });
  expect(res.status, JSON.stringify(res.json)).toBeLessThan(300);
  const product = res.json as Product;

  await page.goto(`/s/${store.id}/orders`);
  const column = (name: string) => page.getByRole('region', { name });
  await page.getByRole('button', { name: 'Turn on alerts' }).click();
  await page.locator('html[data-live-room="joined"]').waitFor();
  const chimes = () =>
    page.evaluate(() => Number(document.documentElement.dataset.orderChimes ?? 0));
  expect(await chimes()).toBe(0);

  // 1. Placed from the API: on the board within a second, with sound.
  const placed = JSON.parse(
    await control('order', { id: store.id, product: product.id, quantity: '1', name: 'Rosa' }),
  ) as { id: string; code: string; customerToken: string };
  const started = Date.now();
  const card = column('New').getByRole('button', { name: `Open order ${placed.code}` });
  await expect(card).toBeVisible({ timeout: 1_000 });
  expect(Date.now() - started).toBeLessThan(1_000);
  await expect.poll(chimes, { timeout: 1_000 }).toBe(1);

  // 2. The customer is watching the order.
  const socket = createSocket({ url: API, getToken: () => placed.customerToken });
  try {
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', reject);
    });
    const ack = (await socket
      .timeout(2_000)
      .emitWithAck(SocketCommand.JOIN, { room: Rooms.order(placed.id) })) as RoomAck;
    expect(ack.ok).toBe(true);
    type Updated = SocketEventPayload<typeof SocketEvent.ORDER_UPDATED>;
    const updates: { at: number; payload: Updated }[] = [];
    socket.on(SocketEvent.ORDER_UPDATED, (payload: Updated) =>
      updates.push({ at: Date.now(), payload }),
    );

    // 3. The store accepts on the web.
    await card.click();
    const panel = page.getByRole('dialog', { name: `Order ${placed.code}` });
    await panel.getByRole('button', { name: 'Accept' }).click();
    const accept = page.getByRole('dialog', { name: `Accept order ${placed.code}` });
    const acceptedAt = Date.now();
    await accept.getByRole('button', { name: 'Accept' }).click();
    await expect(panel.getByRole('status')).toHaveText(`Order ${placed.code} accepted.`);

    // 4. The customer hears about it live, and the refetch shows the new status.
    await expect
      .poll(() => updates.find((u) => u.payload.data.status === 'confirmed'), { timeout: 2_000 })
      .toBeTruthy();
    const confirmed = updates.find((u) => u.payload.data.status === 'confirmed');
    if (!confirmed) throw new Error('no order.updated with status confirmed');
    expect(confirmed.at - acceptedAt).toBeLessThan(2_000);
    expect(confirmed.payload.id).toBe(placed.id);
    expect(confirmed.payload.data.previousStatus).toBe('placed');
    expect(keysForEvent(SocketEvent.ORDER_UPDATED, confirmed.payload)).toContainEqual(
      queryKeys.orders.detail(placed.id),
    );
    const view = await fetch(`${API}/v1/orders/${placed.id}`, {
      headers: {
        authorization: `Bearer ${placed.customerToken}`,
        'x-app-platform': 'customer',
        'x-app-version': '1.0.0',
      },
    });
    expect(view.status).toBe(200);
    const order = (await view.json()) as { status: string; version: number };
    expect(order.status).toBe('confirmed');
    expect(order.version).toBeGreaterThanOrEqual(confirmed.payload.version);
  } finally {
    socket.disconnect();
  }

  // The card moved to Preparing on the board.
  await page.keyboard.press('Escape');
  await expect(
    column('Preparing').getByRole('button', { name: `Open order ${placed.code}` }),
  ).toBeVisible();
});
