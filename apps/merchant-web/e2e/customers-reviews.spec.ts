import { control, createStore, expect, randomPhone, signIn, test } from './helpers';

test('customers can be blocked and unblocked; reviews get replies and reports', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const phone = randomPhone();
  await page.goto('/login');
  await signIn(page, phone);
  const store = await createStore(page, phone, 'Sabawan ni Pedring');
  await control('activate', { id: store.id });
  await control('review', {
    id: store.id,
    name: 'Maria',
    rating: '2',
    comment: 'Malamig ang sabaw',
  });
  await control('review', { id: store.id, name: 'Juan', rating: '5' });

  await page.goto(`/s/${store.id}/customers`);
  const table = page.getByRole('table', { name: 'Customers' });
  await expect(table).toContainText('Maria C.');
  await expect(table).toContainText('Juan C.');
  await expect(table).toContainText('₱100.00');

  await page.getByRole('button', { name: 'Block Maria C.' }).click();
  const dialog = page.getByRole('dialog', { name: 'Block Maria C.?' });
  await dialog.getByLabel('Reason (only your team sees this)').fill('Cancels every order');
  await dialog.getByRole('button', { name: 'Block' }).click();
  await expect(page.getByRole('status')).toHaveText('Maria C. is blocked.');
  await page.getByLabel('Show').selectOption('blocked');
  await expect(table).toContainText('Cancels every order');
  await expect(table).not.toContainText('Juan C.');
  await page.getByRole('button', { name: 'Unblock Maria C.' }).click();
  await expect(page.getByRole('status')).toHaveText('Maria C. can order again.');
  await expect(table).toContainText('No customers here.');

  await page.goto(`/s/${store.id}/reviews`);
  const rating = page.getByRole('region', { name: 'Average rating' });
  await expect(rating).toContainText('3.5');
  await expect(rating).toContainText('2 reviews');
  await expect(page.getByRole('region', { name: 'Weekly rating' })).not.toContainText(
    'Not enough reviews',
  );
  const list = page.getByRole('list', { name: 'Reviews' });
  await expect(list.getByRole('article')).toHaveCount(2);

  await page.getByRole('combobox', { name: 'Rating', exact: true }).selectOption('2');
  await expect(list.getByRole('article')).toHaveCount(1);
  const maria = list.getByRole('article', { name: 'Maria C.' });
  await expect(maria).toContainText('Malamig ang sabaw');

  await maria.getByRole('button', { name: 'Reply' }).click();
  await maria.getByLabel('Public reply to Maria C.').fill('Pasensya po, aayusin namin.');
  await maria.getByRole('button', { name: 'Post reply' }).click();
  await expect(maria.getByRole('status')).toHaveText('Reply posted.');
  await expect(maria).toContainText('Pasensya po, aayusin namin.');

  await maria.getByRole('button', { name: 'Report' }).click();
  const report = page.getByRole('dialog', { name: 'Report this review to eBalangay' });
  await report.getByLabel('Reason', { exact: true }).click();
  await page.getByRole('option', { name: 'Fake, not a real order' }).click();
  await report.getByRole('button', { name: 'Send report' }).click();
  await expect(maria.getByRole('status')).toHaveText('Thanks. An admin will check this review.');
  await expect(maria).toContainText('Reported');
  await expect(maria.getByRole('button', { name: 'Report' })).toBeHidden();

  await page.getByLabel('Waiting for a reply only').check();
  await page.getByRole('combobox', { name: 'Rating', exact: true }).selectOption('');
  await expect(list.getByRole('article')).toHaveCount(1);
  await expect(list.getByRole('article', { name: 'Juan C.' })).toBeVisible();

  await page.reload();
  await expect(page.getByText('Pasensya po, aayusin namin.')).toBeVisible();
});
