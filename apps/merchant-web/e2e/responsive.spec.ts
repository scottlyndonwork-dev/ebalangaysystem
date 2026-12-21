import { getServerT } from '@ebalangay/i18n/server';
import type { Page } from '@playwright/test';
import { LOCALE_COOKIE } from '../src/lib/cookie-names';
import { callApi, control, createStore, expect, randomPhone, signIn, test } from './helpers';

const SIZES = [
  { name: 'tablet upright', width: 768, height: 1024 },
  { name: 'tablet sideways', width: 1024, height: 768 },
] as const;

/** Anything past the right edge of the screen, outside areas that scroll on purpose. */
const tooWide = (page: Page) =>
  page.evaluate(() => {
    const scrolls = (el: Element | null): boolean =>
      !!el &&
      el !== document.body &&
      el !== document.documentElement &&
      (/(auto|scroll)/.test(getComputedStyle(el).overflowX) || scrolls(el.parentElement));
    return [...document.querySelectorAll('body *')]
      .filter((el) => {
        const box = el.getBoundingClientRect();
        return box.width > 1 && box.right > window.innerWidth + 1 && !scrolls(el.parentElement);
      })
      .map((el) => `${el.tagName} "${(el.textContent ?? '').trim().slice(0, 40)}"`);
  });

// One person per round: the API limits each signed-in person to 300 requests a minute.
for (const locale of ['en', 'fil', 'ceb'] as const) {
  for (const { name, width, height } of SIZES) {
    test(`every page fits a ${name} (${locale})`, async ({ page, context, baseURL }) => {
      test.setTimeout(120_000);
      const phone = randomPhone();
      await page.goto('/login');
      await signIn(page, phone);
      const open = await createStore(page, phone, 'Kusina ni Nena sa J.C. Aquino Avenue');
      await control('activate', { id: open.id });
      await callApi(page, 'PATCH', `/v1/merchants/${open.id}`, { wholesaleEnabled: true });
      const draft = await createStore(page, phone, 'Nena Grocery');
      const paths = [
        ...[
          'dashboard',
          'finance',
          'staff',
          'staff/activity',
          'catalog',
          'catalog/categories',
          'catalog/new',
          'catalog/import',
          'inventory',
          'inventory/movements',
          'inventory/report',
          'menu-schedules',
          'wholesale',
          'wholesale/orders',
        ].map((p) => `/s/${open.id}/${p}`),
        ...['profile', 'hours', 'delivery', 'ordering', 'performance'].map(
          (tab) => `/s/${open.id}/settings/${tab}`,
        ),
        ...['basics', 'documents', 'location', 'hours', 'payout', 'plan', 'status'].map(
          (step) => `/apply/${draft.id}/${step}`,
        ),
        `/s/${draft.id}/dashboard`,
        '/open-store',
        '/account',
      ];
      const t = getServerT(locale);
      const failed = page
        .getByText(t('merchant:errorPage.title'))
        .or(page.getByText(t('merchant:errorPage.notFoundTitle')));
      await context.addCookies([{ name: LOCALE_COOKIE, value: locale, url: baseURL ?? '' }]);
      await page.setViewportSize({ width, height });
      for (const path of paths) {
        await page.goto(path);
        await expect(page).toHaveURL(path);
        await expect(page.locator('html')).toHaveAttribute('lang', locale);
        await expect(page.getByRole('main')).toBeVisible();
        await page.waitForLoadState('networkidle');
        await expect(failed, path).toHaveCount(0);
        expect.soft(await tooWide(page), path).toEqual([]);
      }
    });
  }
}

test('on a small screen the menu slides over and closes after a choice', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 900 });
  const phone = randomPhone();
  await page.goto('/login');
  await signIn(page, phone);
  const store = await createStore(page, phone, 'Kusina ni Nena');
  await page.goto(`/s/${store.id}/dashboard`);
  const drawer = page.getByRole('dialog', { name: 'Store menu' });
  await page.getByRole('button', { name: 'Open menu' }).click();
  await drawer.getByRole('link', { name: 'Staff' }).click();
  await expect(page).toHaveURL(`/s/${store.id}/staff`);
  await expect(drawer).toHaveCount(0);
});
