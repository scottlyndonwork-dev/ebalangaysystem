import { control, createStore, expect, randomPhone, signIn, test } from './helpers';

// 1×1 PNG; the API re-encodes photos to WebP.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

test('stories: post a photo, followers get a push, see reach, take it down', async ({ page }) => {
  test.setTimeout(90_000);
  const phone = randomPhone();
  await page.goto('/login');
  await signIn(page, phone);
  const store = await createStore(page, phone, 'Puto ni Inday');
  await control('activate', { id: store.id });
  await control('followers', { id: store.id, count: '1' });

  await page.goto(`/s/${store.id}/promotions/stories`);
  await expect(page.getByText('No live stories.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'New story' }).click();
  const dialog = page.getByRole('dialog', { name: 'New story' });
  await dialog.getByRole('button', { name: 'Post story' }).click();
  await expect(dialog.getByText('Choose a photo or video first.')).toBeVisible();
  await dialog
    .getByLabel('Photo or video')
    .setInputFiles({ name: 'clip.mov', mimeType: 'video/quicktime', buffer: Buffer.from('x') });
  await expect(dialog.getByText('Choose a JPG, PNG or WebP photo', { exact: false })).toBeVisible();
  await dialog
    .getByLabel('Photo or video')
    .setInputFiles({ name: 'puto.png', mimeType: 'image/png', buffer: PNG });
  await expect(dialog.getByRole('img', { name: 'Story photo' })).toBeVisible();
  await dialog.getByLabel('Caption').fill('Bag-ong luto nga puto');
  await dialog.getByRole('button', { name: 'Post story' }).click();
  await expect(page.getByRole('status')).toHaveText('Story posted. Your followers got a push.');

  const list = page.getByRole('list', { name: 'Live stories' });
  const card = list.getByRole('listitem');
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('Bag-ong luto nga puto');
  await expect(card).toContainText('Followers notified');
  await expect(card).toContainText('0 views');
  await expect(card).toContainText(/Gone in 2[34]h/);

  // One follower already there and one new one watch it.
  await control('followers', { id: store.id, count: '1', view: '1' });
  await page.reload();
  await expect(card).toContainText('1 view');
  await expect(card).toContainText('1 follower watched · 100% of viewers follow you');

  await card.getByRole('button', { name: 'Take down' }).click();
  await page
    .getByRole('alertdialog', { name: 'Take down this story?' })
    .getByRole('button', { name: 'Take down' })
    .click();
  await expect(page.getByRole('status')).toHaveText('Story taken down.');
  await expect(page.getByText('No live stories.', { exact: false })).toBeVisible();
});

test('followers: send one message a day and see it in the history', async ({ page }) => {
  test.setTimeout(90_000);
  const phone = randomPhone();
  await page.goto('/login');
  await signIn(page, phone);
  const store = await createStore(page, phone, 'Sikwate Corner');
  await control('activate', { id: store.id });

  await page.goto(`/s/${store.id}/promotions/followers`);
  await expect(page.getByText('Nobody follows your store yet.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send to followers' })).toBeDisabled();

  await control('followers', { id: store.id, count: '2' });
  await page.reload();
  await expect(page.getByTestId('follower-count')).toHaveText('2 followers');
  await expect(page.getByText('1 of 1 left today')).toBeVisible();
  await page.getByRole('textbox', { name: 'Title' }).fill('Sikwate ug puto');
  await page
    .getByRole('textbox', { name: 'Message' })
    .fill('Libre puto sa matag sikwate karong hapon!');
  await expect(page.getByText('How it looks')).toBeVisible();
  await page.getByRole('button', { name: 'Send to followers' }).click();
  await expect(page.getByText('Sent to 2 followers.')).toBeVisible();

  await expect(page.getByText('You can send the next one', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send to followers' })).toBeDisabled();
  const history = page.getByRole('region', { name: 'Sent messages' });
  await expect(history).toContainText('Sikwate ug puto');
  await expect(history).toContainText('Sent to 2 followers');
});
