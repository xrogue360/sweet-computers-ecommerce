import { expect, test, type Page } from '@playwright/test';
import { markEmailVerified } from './db';

/** Uses the development [SAMPLE] catalog, zones and SAMPLE coupons seeded into the TEST database. */
const SWITCH = '/product/sample-linkra-8-port-gigabit-switch';
const unique = () => `e2e3.${Date.now()}.${Math.random().toString(36).slice(2, 7)}@example.test`;

async function cartCount(page: Page) {
  return page.getByRole('link', { name: /^Cart \(\d+ items?\)$/ }).getAttribute('aria-label');
}

test('guest: add to cart, adjust quantity, apply coupon and check out to the payment step', async ({ page }) => {
  await page.goto(SWITCH);
  await page.locator('#purchase').getByRole('button', { name: 'Add to cart' }).click();
  await expect.poll(() => cartCount(page)).toBe('Cart (1 item)');

  await page.goto('/cart');
  await expect(page.getByRole('heading', { name: 'Your cart' })).toBeVisible();
  await page.getByRole('button', { name: 'Increase quantity' }).click();
  await expect(page.getByText('₦64,000').first()).toBeVisible();

  await page.getByLabel('Coupon code').fill('sample10');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByText('Discount (SAMPLE10)')).toBeVisible();
  await expect(page.getByText('−₦6,400')).toBeVisible();

  await page.getByRole('button', { name: 'Checkout' }).click();
  await expect(page).toHaveURL(/\/checkout$/);
  await page.getByLabel('Full name').fill('E2E Buyer');
  await page.getByLabel('Email address').fill(unique());
  await page.getByLabel('Phone number').fill('08031234567');
  await page.getByRole('button', { name: 'Continue to delivery' }).click();

  // Recipient defaults to the contact person.
  await expect(page.getByLabel('Recipient’s full name')).toHaveValue('E2E Buyer');
  await page.getByLabel('Street address').fill('12 Sample Street');
  await page.getByLabel('City / town').fill('Ikeja');
  await page.getByLabel('State', { exact: true }).selectOption('Lagos');
  await page.getByRole('button', { name: 'Review order' }).click();

  await expect(page.getByRole('heading', { name: 'Review your order' })).toBeVisible();
  await expect(page.getByText('Delivery to Ikeja, Lagos')).toBeVisible();
  // 64,000 − 6,400 + 2,000 (sample Ikeja rate)
  await expect(page.getByText('₦59,600')).toBeVisible();
  await page.getByRole('button', { name: 'Continue to payment' }).click();
  await expect(page.getByRole('heading', { name: 'Payment' })).toBeVisible();
  // Either a payment method is offered, or the store says payment isn’t switched on yet.
  await expect(page.getByText(/Payment isn’t set up yet|Card, bank or USSD/).first()).toBeVisible();
});

test('delivery to an uncovered state is refused, pickup works', async ({ page }) => {
  await page.goto(SWITCH);
  await page.locator('#purchase').getByRole('button', { name: 'Add to cart' }).click();
  await expect.poll(() => cartCount(page)).toBe('Cart (1 item)');
  await page.goto('/checkout');
  await page.getByLabel('Full name').fill('E2E Buyer');
  await page.getByLabel('Email address').fill(unique());
  await page.getByLabel('Phone number').fill('08031234567');
  await page.getByRole('button', { name: 'Continue to delivery' }).click();
  await page.getByLabel('Street address').fill('1 Test Road');
  await page.getByLabel('City / town').fill('Gusau');
  await page.getByLabel('State', { exact: true }).selectOption('Zamfara');
  await page.getByRole('button', { name: 'Review order' }).click();
  await expect(page.getByText(/don't currently deliver to Zamfara/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue to payment' })).toBeDisabled();

  await page.getByRole('button', { name: 'Edit' }).nth(1).click();
  await page.getByText('Pickup', { exact: true }).click();
  await page.getByRole('radio', { name: /\[SAMPLE\] Pickup point/ }).check();
  await page.getByRole('button', { name: 'Review order' }).click();
  await expect(page.getByText('Pickup: [SAMPLE] Pickup point')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue to payment' })).toBeEnabled();
});

test('buy now goes straight to checkout; variants must be chosen', async ({ page }) => {
  await page.goto('/product/sample-cirrus-ergonomic-mouse');
  await page.getByRole('button', { name: 'White', exact: true }).click();
  await page.getByRole('button', { name: 'Buy now' }).click();
  await expect(page).toHaveURL(/\/checkout$/);
  await expect(page.getByText('1 item')).toBeVisible();
});

test('guest wishlist prompts sign-in; a new verified account keeps the guest cart', async ({ page }) => {
  await page.goto(SWITCH);
  await page.locator('#purchase').getByRole('button', { name: 'Add to cart' }).click();
  await expect.poll(() => cartCount(page)).toBe('Cart (1 item)');
  await page.locator('#purchase').getByRole('button', { name: /Save .* to wishlist/ }).click();
  await expect(page).toHaveURL(/\/login\?next=/);

  await page.goto('/register');
  await page.getByLabel('First name').fill('Wish');
  await page.getByLabel('Last name').fill('Lister');
  const email = unique();
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill('E2ePassw0rd');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await markEmailVerified(email); // stand-in for clicking the emailed link
  await page.goto('/login?next=/account');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill('E2ePassw0rd');
  await page.getByRole('button', { name: 'Sign in' }).click();
  // Wait for the account page itself ("/login?next=/account" also ends in "/account").
  await expect(page.getByRole('heading', { name: 'Hello, Wish' })).toBeVisible();
  await expect.poll(() => cartCount(page)).toBe('Cart (1 item)'); // guest cart merged into the new account

  await page.goto(SWITCH);
  await expect(page.getByRole('button', { name: 'Account menu' })).toBeVisible(); // session loaded
  await page.locator('#purchase').getByRole('button', { name: /Save .* to wishlist/ }).click();
  await expect(page.locator('#purchase').getByRole('button', { name: /Remove .* from wishlist/ })).toBeVisible();
  await page.goto('/account/wishlist');
  await expect(page.getByRole('heading', { name: /8-Port Gigabit Switch/ })).toBeVisible();

  await page.goto('/account/addresses');
  await page.getByRole('button', { name: 'Add address' }).click();
  await page.getByLabel('Label (optional)').fill('Office');
  await page.getByLabel('Recipient’s full name').fill('Wish Lister');
  await page.getByLabel('Phone number').fill('08031234567');
  await page.getByLabel('Street address').fill('5 Office Close');
  await page.getByLabel('City / town').fill('Abuja');
  await page.getByLabel('State', { exact: true }).selectOption('FCT');
  await page.getByRole('button', { name: 'Save address' }).click();
  const main = page.getByRole('main');
  await expect(main.getByText('Office', { exact: true })).toBeVisible();
  await expect(main.getByText('Default', { exact: true })).toBeVisible();

  await page.goto('/account/orders');
  await expect(page.getByRole('heading', { name: 'No orders yet' })).toBeVisible();
});

test('mobile shows a sticky add-to-cart bar on product pages', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'mobile-only');
  await page.goto(SWITCH);
  const sticky = page.getByRole('button', { name: 'Add to cart (sticky)' });
  await expect(sticky).toBeVisible();
  await sticky.click();
  await expect.poll(() => cartCount(page)).toBe('Cart (1 item)');
});
