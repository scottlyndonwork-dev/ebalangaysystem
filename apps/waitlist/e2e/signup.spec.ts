import {
  businessDetails,
  control,
  customerDetails,
  enterCode,
  expect,
  newVisitor,
  progress,
  randomDigits,
  reserve,
  tap,
  test,
} from './helpers';

test('customer signs up and answers the full questionnaire', async ({ page }) => {
  const answered = Number(await control('events', { name: 'question_answered' }));
  const digits = randomDigits();
  await reserve(page, digits);
  await customerDetails(page, 'Ana');

  await expect(page).toHaveURL(/\/join\/questions$/);
  await expect(
    page.getByRole('heading', { name: 'Your account is saved. One more minute?' }),
  ).toBeVisible();
  await tap(page, 'Start');

  await expect(progress(page)).toHaveText('Question 1 of 6');
  await tap(page, '3-5');
  await expect(progress(page)).toHaveText('Question 2 of 6');
  await tap(page, 'Grab');

  // Problems: shuffled per person, "None of these" always last.
  await expect(progress(page)).toHaveText('Question 3 of 6');
  const options = page.locator('main ul button');
  await expect(options.last()).toHaveText('None of these');
  await tap(page, 'Worried the seller was a scam');
  await tap(page, 'Store replied late or not at all');
  await tap(page, 'Next');

  // "Most" offers only this person's picks.
  await expect(progress(page)).toHaveText('Question 4 of 6');
  await expect(options).toHaveCount(2);
  await tap(page, 'Worried the seller was a scam');

  await expect(progress(page)).toHaveText('Question 5 of 6');
  await tap(page, 'Waited');

  await expect(progress(page)).toHaveText('Question 6 of 6');
  await tap(page, 'Cooked food');
  await tap(page, 'Groceries');
  await expect(page.getByRole('button', { name: 'Medicine' })).toBeDisabled();
  await tap(page, 'Next');

  await page.getByLabel(/Anything else we should fix first/).fill('Faster delivery');
  await tap(page, 'Finish');

  await expect(page).toHaveURL(/\/me$/);
  await expect(page.getByRole('heading', { name: "You're in, Ana." })).toBeVisible();
  await expect(page.getByText(/^Early bird no\. \d+$/)).toBeVisible();
  await expect(
    page.getByRole('link', { name: /Answer the questions|Finish the questions/ }),
  ).toHaveCount(0);
  // Each answer was counted as an anonymous event.
  await expect
    .poll(async () => Number(await control('events', { name: 'question_answered' })))
    .toBeGreaterThanOrEqual(answered + 6);
});

test('"None of these" skips the follow-up questions', async ({ page }) => {
  await reserve(page, randomDigits());
  await customerDetails(page);
  await tap(page, 'Start');
  await tap(page, 'None');
  await tap(page, 'Call or text');
  await tap(page, 'Worried the seller was a scam');
  await tap(page, 'None of these');
  // Picking it clears the other picks.
  await expect(page.getByRole('button', { name: 'Worried the seller was a scam' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await tap(page, 'Next');
  // "Most" and "What did you do" are gone: 6 questions became 4.
  await expect(progress(page)).toHaveText('Question 4 of 4');
  await expect(page.getByRole('heading', { name: /What do you buy most often/ })).toBeVisible();
});

test('business signs up and skips the questions', async ({ page }) => {
  await reserve(page, randomDigits(), '/negosyo');
  await expect(
    page.getByRole('heading', { name: 'Your business account is reserved. Tell us about it.' }),
  ).toBeVisible();
  await businessDetails(page, 'Ben', 'Ben Store');
  await tap(page, 'Skip for now');

  await expect(page).toHaveURL(/\/me$/);
  await expect(page.getByRole('heading', { name: 'Ben Store is on the list.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Answer the questions' })).toBeVisible();
});

test('both roles on one number: business questions first, the number on the list once', async ({
  page,
  browser,
}) => {
  const digits = randomDigits();
  await reserve(page, digits);
  await customerDetails(page, 'Cora');
  await tap(page, 'Skip for now');
  await expect(page.getByRole('heading', { name: "You're in, Cora." })).toBeVisible();

  // Later, on another phone, the same number joins as a business.
  const other = await newVisitor(browser);
  await reserve(other, digits, '/negosyo');
  await expect(other.getByText("You're already on the list. Welcome back.")).toBeVisible();
  await expect(other.getByLabel('First name')).toHaveValue('Cora');
  await other.getByLabel('Business name').fill('Cora Bakery');
  await other.getByLabel('Business type').selectOption({ label: 'Restaurant or carinderia' });
  await tap(other, 'Continue');

  await expect(
    other.getByText('Tell us how you run your business today.', { exact: false }),
  ).toBeVisible();
  await tap(other, 'Skip for now');
  await expect(other).toHaveURL(/\/me$/);
  // Signed up first as a customer: that stays their heading; both sets are still open.
  await expect(other.getByRole('heading', { name: "You're in, Cora." })).toBeVisible();
  await other.getByRole('link', { name: 'Answer the questions' }).click();
  await expect(
    other.getByText('Tell us how you run your business today.', { exact: false }),
  ).toBeVisible();
});

test('leaving right after the code keeps the account, and coming back opens the details', async ({
  page,
  browser,
}) => {
  const digits = randomDigits();
  await reserve(page, digits);
  await expect(page.getByLabel('First name')).toBeVisible();
  await page.context().close();

  // Another phone, later: log in with the number and land on the unfinished details.
  const back = await newVisitor(browser);
  await back.goto('/login');
  await back.getByLabel('Mobile number').fill(digits);
  await tap(back, 'Send my code');
  await enterCode(back, digits);
  await expect(back).toHaveURL(/\/join$/);
  await customerDetails(back, 'Dina');
  await expect(back).toHaveURL(/\/join\/questions$/);
});
