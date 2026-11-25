import { expect, test } from '@playwright/test';

/** Runs against the development [SAMPLE] catalog seeded into the TEST database by global-setup. */
const AERO = '/product/sample-novatek-aero-14-laptop';

test('homepage shows the banner carousel and product shelves', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Featured promotions' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Featured Products' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Latest Arrivals' })).toBeVisible();
  // "Why Shop With Us" has no admin-written content, so it must not render invented claims.
  await expect(page.getByRole('heading', { name: 'Why Shop With Us' })).toHaveCount(0);
});

test('search suggestions tolerate typos and lead to results and a product page', async ({ page }) => {
  await page.goto('/');
  // Only the visible search box (desktop or mobile layout) is exposed to role queries.
  const box = page.getByRole('combobox', { name: 'Search products' }).first();
  await box.fill('ruoter');
  const list = page.getByRole('listbox', { name: 'Search suggestions' });
  await expect(list.getByRole('option', { name: /Wi-Fi 6 Router/ })).toBeVisible();
  await box.press('Enter');
  await expect(page).toHaveURL(/\/search\?q=ruoter/);
  await expect(page.getByText(/Showing results for/)).toContainText('router');
  await page.getByRole('link', { name: /Linkra AX1800 Wi-Fi 6 Router/ }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: /Wi-Fi 6 Router/ })).toBeVisible();
});

test('category filters and sorting live in the URL', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop sidebar');
  await page.goto('/category/computers');
  await expect(page.getByText('7 products')).toBeVisible();
  // Filters update via a router transition, so assert on the result rather than using check().
  await page.getByRole('checkbox', { name: 'In stock only' }).click();
  await expect(page).toHaveURL(/inStock=1/);
  await expect(page.getByText('6 products')).toBeVisible();
  await page.getByRole('combobox', { name: 'Sort products' }).selectOption('price_asc');
  await expect(page).toHaveURL(/sort=price_asc/);
  await expect(page.getByRole('article').first()).toContainText('Mini PC');
  // Reload keeps the state.
  await page.reload();
  await expect(page.getByRole('checkbox', { name: 'In stock only' })).toBeChecked();
  await page.getByRole('button', { name: 'Clear all' }).click();
  await expect(page).not.toHaveURL(/inStock/);
});

test('mobile filter sheet applies a brand filter', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'mobile-only');
  await page.goto('/category/communications');
  await page.getByRole('button', { name: 'Filters' }).click();
  const sheet = page.getByRole('dialog', { name: 'Filters' });
  await sheet.getByRole('checkbox', { name: /Voltaris/ }).click();
  await expect(page).toHaveURL(/brand=voltaris-sample/);
});

test('product page variant selection updates price, stock and URL', async ({ page }) => {
  await page.goto(AERO);
  await expect(page.getByRole('heading', { level: 1, name: /Novatek Aero 14/ })).toBeVisible();
  await page.getByRole('button', { name: '16GB', exact: true }).click();
  await expect(page).toHaveURL(/variant=DEV-LAP-AERO14-16-512/);
  await expect(page.getByText('₦740,000').filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText('Only 3 left').filter({ visible: true }).first()).toBeVisible();
  await page.getByRole('tab', { name: 'Specifications' }).click();
  await expect(page.getByRole('tabpanel')).toContainText('Screen size');
  await page.getByRole('tab', { name: /Reviews/ }).click();
  await expect(page.getByRole('tabpanel')).toContainText('out of 5');
});

test('compare and recently viewed work across pages', async ({ page }) => {
  await page.goto(AERO);
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  await page.goto('/product/sample-voltaris-slim-15-laptop-ryzen-5-8gb-512gb');
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  await page.goto('/compare');
  const table = page.getByRole('table', { name: 'Product comparison' });
  await expect(table).toContainText('Novatek Aero 14');
  await expect(table).toContainText('Voltaris Slim 15');
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Recently Viewed' })).toBeVisible();
});

test('server-rendered SEO meta, sitemap and 404 status', async ({ request }) => {
  const html = await (await request.get(AERO)).text();
  expect(html).toContain('<meta property="og:title" content="[SAMPLE] Novatek Aero 14 Laptop');
  expect(html).toContain('"@type":"Product"');
  expect(html).toContain('"@type":"BreadcrumbList"');
  expect((await request.get('/product/does-not-exist')).status()).toBe(404);
  const sitemap = await (await request.get('/sitemap.xml')).text();
  expect(sitemap).toContain('/product/sample-novatek-aero-14-laptop');
  expect(sitemap).not.toContain('/checkout');
});
