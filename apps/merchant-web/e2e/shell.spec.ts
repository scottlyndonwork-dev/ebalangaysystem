import {
  addStaff,
  callApi,
  control,
  createStore,
  newVisitor,
  randomPhone,
  signIn,
  expect,
  test,
} from './helpers';

test('an owner sees the whole menu, pauses and reopens, reads notifications, switches store', async ({
  page,
}) => {
  const phone = randomPhone();
  await page.goto('/login');
  await signIn(page, phone);
  const first = await createStore(page, phone, 'Kusina ni Nena');
  await control('activate', { id: first.id });
  await control('notify', { phone, title: 'Welcome to eBalangay' });

  await page.goto('/');
  await expect(page).toHaveURL(`/s/${first.id}/dashboard`);
  const menu = page.getByRole('navigation', { name: 'Store menu' });
  for (const name of ['Dashboard', 'Orders', 'Finance', 'Staff', 'Store settings', 'Support']) {
    await expect(menu.getByRole('link', { name, exact: true })).toBeVisible();
  }
  await expect(menu.getByRole('link', { name: 'Wholesale' })).toHaveCount(0);
  await menu.getByRole('link', { name: 'Finance' }).click();
  await expect(page.getByText('Coming soon')).toBeVisible();

  await page.getByRole('button', { name: /^(Open|Closed)$/ }).click();
  await page.getByLabel('Message to customers').fill('Back at 2 PM');
  await page.getByRole('button', { name: 'Pause orders' }).click();
  await page.getByRole('button', { name: 'Paused' }).click();
  await expect(page.getByText('Customers see: "Back at 2 PM"')).toBeVisible();
  await page.getByRole('button', { name: 'Accept orders again' }).click();
  await expect(page.getByRole('button', { name: /^(Open|Closed)$/ })).toBeVisible();

  await page.getByRole('button', { name: '1 unread notification' }).click();
  await expect(page.getByText('Welcome to eBalangay')).toBeVisible();
  await page.getByRole('button', { name: 'Mark all as read' }).click();
  await expect(page.getByRole('button', { name: 'Mark all as read' })).toHaveCount(0);

  const second = await createStore(page, phone, 'Nena Grocery');
  await page.reload();
  await page.getByRole('combobox', { name: 'Switch store' }).click();
  await page.getByRole('option', { name: 'Nena Grocery' }).click();
  await expect(page).toHaveURL(`/s/${second.id}/dashboard`);
  await expect(page.getByText('Your application is not finished yet.')).toBeVisible();
  await page.goto('/');
  await expect(page).toHaveURL(`/s/${second.id}/dashboard`);
});

test('a change in one tab shows in another at once', async ({ page, context }) => {
  const phone = randomPhone();
  await page.goto('/login');
  await signIn(page, phone);
  const store = await createStore(page, phone, 'Live na Tindahan');
  await control('activate', { id: store.id });

  const other = await context.newPage();
  // The room is joined once the server answers the join; before that an event could be missed.
  const joined = new Promise<void>((resolve) =>
    other.on('websocket', (ws) =>
      ws.on('framereceived', ({ payload }) => {
        if (String(payload).includes('"ok":true')) resolve();
      }),
    ),
  );
  await other.goto(`/s/${store.id}/dashboard`);
  await joined;
  await expect(other.getByRole('button', { name: /^(Open|Closed)$/ })).toBeVisible();

  const res = await callApi(page, 'POST', `/v1/merchants/${store.id}/pause`, { minutes: 30 });
  expect(res.status).toBe(200);
  // Far below the one-minute refresh that runs without live updates.
  await expect(other.getByRole('button', { name: 'Paused' })).toBeVisible({ timeout: 5_000 });
});

test('a cashier cannot open Finance or Staff, and outsiders cannot open the store', async ({
  page,
  browser,
}) => {
  const owner = randomPhone();
  await page.goto('/login');
  await signIn(page, owner);
  const store = await createStore(page, owner, 'Tindahan ni Berto');
  const cashier = randomPhone();
  await addStaff(page, store.id, cashier, 'cashier');

  const theirs = await newVisitor(browser);
  await signIn(theirs, cashier);
  await expect(theirs).toHaveURL(`/s/${store.id}/dashboard`);
  const menu = theirs.getByRole('navigation', { name: 'Store menu' });
  await expect(menu.getByRole('link', { name: 'Orders' })).toBeVisible();
  for (const [name, slug] of [
    ['Finance', 'finance'],
    ['Staff', 'staff'],
  ] as const) {
    await expect(menu.getByRole('link', { name })).toHaveCount(0);
    await theirs.goto(`/s/${store.id}/${slug}`);
    await expect(theirs.getByText('You do not have access to this page')).toBeVisible();
  }
  // Every Finance and Staff endpoint, with valid input so that only the permission can refuse it.
  const some = '00000000-0000-7000-8000-000000000000';
  const account = { method: 'gcash', accountName: 'Jun Cruz', accountNumber: randomPhone() };
  const person = { phone: randomPhone(), displayName: 'Friend', rolePreset: 'cashier' };
  const endpoints: [method: string, path: string, body?: unknown][] = [
    ['GET', 'staff'],
    ['POST', 'staff', person],
    ['PATCH', `staff/${some}`, { displayName: 'Boss' }],
    ['DELETE', `staff/${some}`],
    ['GET', 'activity'],
    ['GET', 'balance'],
    ['GET', 'transactions'],
    ['GET', 'payout-accounts'],
    ['POST', 'payout-accounts', account],
    ['POST', `payout-accounts/${some}/default`],
    ['DELETE', `payout-accounts/${some}`],
    ['GET', 'settlements'],
    ['GET', `settlements/${some}`],
    ['GET', `settlements/${some}/items`],
    ['GET', `settlements/${some}/statement`],
  ];
  for (const [method, path, body] of endpoints) {
    const url = `/v1/merchants/${store.id}/${path}`;
    expect((await callApi(theirs, method, url, body)).status, `${method} ${path}`).toBe(403);
    // The owner gets past the permission check on the same request.
    expect((await callApi(page, method, url, body)).status, `owner ${method} ${path}`).not.toBe(
      403,
    );
  }

  const outsider = await newVisitor(browser);
  await signIn(outsider, randomPhone());
  for (const path of [store.id, 'not-an-id']) {
    await outsider.goto(`/s/${path}/dashboard`);
    await expect(outsider.getByText('Page not found')).toBeVisible();
  }
});
