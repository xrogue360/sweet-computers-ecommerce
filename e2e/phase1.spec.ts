import { expect, test } from '@playwright/test';
import { markEmailVerified } from './db';

const unique = () => `e2e.${Date.now()}.${Math.random().toString(36).slice(2, 7)}@example.test`;
const PASSWORD = 'E2ePassw0rd';

test('home shows seeded categories and SPA routes survive a hard refresh', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Shop by Category' })).toBeVisible();
  await expect(page.locator('#categories').getByRole('link', { name: /Networking/ })).toBeVisible();

  await page.goto('/category/computers-laptops');
  await expect(page.getByRole('heading', { level: 1, name: 'Laptops' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Laptops' })).toBeVisible();

  await page.goto('/this-does-not-exist');
  await expect(page.getByRole('heading', { name: /couldn't find that page/ })).toBeVisible();
});

test('register → verify email → account → sign out → sign in', async ({ page }) => {
  const email = unique();
  await page.goto('/register');
  await page.getByLabel('First name').fill('Ada');
  await page.getByLabel('Last name').fill('Obi');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();

  // Not signed in until the email is verified.
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await page.goto('/login?next=/account');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Verify your email to continue')).toBeVisible();

  // Stand-in for clicking the emailed link (a browser test can't read the email).
  await markEmailVerified(email);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByRole('heading', { name: 'Hello, Ada' })).toBeVisible();

  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/$/);

  await page.goto('/account');
  await expect(page).toHaveURL(/\/login\?next=%2Faccount/);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill('wrong-password1');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Incorrect email or password' })).toBeVisible();

  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Hello, Ada' })).toBeVisible();
});

test('registration shows validation errors without submitting', async ({ page }) => {
  await page.goto('/register');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('First name is required')).toBeVisible();
  await expect(page.getByText('Enter a valid email address')).toBeVisible();
});

test('customers are kept out of /admin', async ({ page }) => {
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin/);
});

test('mobile navigation opens and navigates to a subcategory', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'mobile-only');
  await page.goto('/');
  await page.getByRole('button', { name: 'Open menu' }).click();
  const menu = page.getByRole('dialog', { name: 'Menu' });
  await expect(menu).toBeVisible();
  await menu.getByRole('button', { name: 'Show Networking subcategories' }).click();
  await menu.getByRole('link', { name: 'Routers' }).click();
  await expect(menu).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name: 'Routers' })).toBeVisible();
});
