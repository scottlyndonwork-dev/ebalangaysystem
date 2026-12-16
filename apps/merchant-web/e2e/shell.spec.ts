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
  for (const path of ['staff', 'activity', 'payout-accounts']) {
    const res = await callApi(theirs, 'GET', `/v1/merchants/${store.id}/${path}`);
    expect(res.status, path).toBe(403);
  }

  const outsider = await newVisitor(browser);
  await signIn(outsider, randomPhone());
  for (const path of [store.id, 'not-an-id']) {
    await outsider.goto(`/s/${path}/dashboard`);
    await expect(outsider.getByText('Page not found')).toBeVisible();
  }
});
