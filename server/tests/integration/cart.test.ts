import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../../src/app';
import { prisma } from '../../src/lib/prisma';
import { refreshProductDenormalized } from '../../src/services/catalog/denormalize';
import { invalidateCategoryCache } from '../../src/services/catalog/categories';
import { browserClient, registerVerified, uniqueEmail } from '../helpers';

/** Uniquely-named data per run; the test DB is never wiped. */
const RUN = `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const PASSWORD = 'Cart0Passw0rd';
let app: Express;
const P: Record<string, { id: string; variants: string[] }> = {};
let pickupId = '';

async function product(key: string, opts: { price: number; sale?: number; stock?: number; type?: 'DIGITAL'; variants?: { price: number; stock: number }[] }) {
  const p = await prisma.product.create({
    data: {
      sku: `${RUN}-${key}`.toUpperCase(),
      slug: `${RUN}-${key}`,
      title: `Cart ${key} ${RUN}`,
      regularPrice: opts.price,
      salePrice: opts.sale ?? null,
      isPublished: true,
      type: opts.type ?? 'PHYSICAL',
      hasVariants: Boolean(opts.variants),
      inventory: opts.variants ? undefined : { create: { onHand: opts.stock ?? 10, trackInventory: opts.type !== 'DIGITAL' } },
    },
  });
  const variants: string[] = [];
  for (const [i, v] of (opts.variants ?? []).entries()) {
    const row = await prisma.productVariant.create({
      data: { productId: p.id, sku: `${RUN}-${key}-V${i}`.toUpperCase(), name: `V${i}`, options: { size: `S${i}` }, regularPrice: v.price, inventory: { create: { onHand: v.stock } } },
    });
    variants.push(row.id);
  }
  await refreshProductDenormalized(prisma, p.id);
  P[key] = { id: p.id, variants };
}

const contact = { fullName: 'Ada Obi', email: `quote-${RUN}@example.test`, phone: '08031234567' };
const address = (state: string, city = 'Town') => ({ fullName: 'Ada Obi', phone: '08031234567', line1: '12 Sample Street', city, state });

beforeAll(async () => {
  app = createApp();
  invalidateCategoryCache();
  await product('simple', { price: 10000, stock: 10 });
  await product('scarce', { price: 50000, stock: 3 });
  await product('sale', { price: 20000, sale: 15000, stock: 10 });
  await product('var', { price: 0, variants: [{ price: 30000, stock: 5 }, { price: 35000, stock: 0 }] });
  await product('digital', { price: 45000, type: 'DIGITAL' });
  await product('pricey', { price: 600000, stock: 5 });

  await prisma.deliveryZone.create({
    data: { name: `Zone ${RUN}`, states: ['Kano'], baseFee: 4000, freeShippingThreshold: 500000, estimatedDaysMin: 2, estimatedDaysMax: 4, rates: { create: [{ state: 'Kano', city: 'Nassarawa', fee: 3000 }] } },
  });
  pickupId = (await prisma.pickupLocation.create({ data: { name: `Pickup ${RUN}`, address: 'Test address', city: 'Kano', state: 'Kano' } })).id;
  await prisma.coupon.createMany({
    data: [
      { code: `PCT${RUN}`.toUpperCase(), discountType: 'PERCENTAGE', value: 10, minSpend: 15000 },
      { code: `SHIP${RUN}`.toUpperCase(), discountType: 'FREE_SHIPPING', value: 0 },
      { code: `ONCE${RUN}`.toUpperCase(), discountType: 'FIXED', value: 1000, usageLimit: 1, usedCount: 1 },
    ],
  });
});

afterAll(async () => {
  // Keep the shared test DB storefront clean for e2e runs.
  await prisma.product.updateMany({ where: { sku: { startsWith: `${RUN}-`.toUpperCase() } }, data: { isPublished: false } });
  await prisma.deliveryZone.updateMany({ where: { name: `Zone ${RUN}` }, data: { isActive: false } });
  await prisma.pickupLocation.updateMany({ where: { id: pickupId }, data: { isActive: false } });
  await prisma.$disconnect();
});

const add = (c: Awaited<ReturnType<typeof browserClient>>, key: string, quantity = 1, variant?: number) =>
  c.post('/api/cart/items', { productId: P[key]!.id, variantId: variant !== undefined ? P[key]!.variants[variant] : undefined, quantity });

describe('guest cart (MySQL)', () => {
  it('persists via an HttpOnly cookie and isolates carts between browsers', async () => {
    const a = await browserClient(app);
    expect((await a.get('/api/cart')).body.cart.lines).toEqual([]);
    const res = await add(a, 'simple', 2);
    expect(res.status).toBe(201);
    expect(String(res.headers['set-cookie'])).toMatch(/sc_cart=.*HttpOnly/i);
    const cart = (await a.get('/api/cart')).body.cart;
    expect(cart.lines).toHaveLength(1);
    expect(cart).toMatchObject({ itemCount: 2, totals: { subtotal: '20000.00', shipping: null } });

    const b = await browserClient(app);
    expect((await b.get('/api/cart')).body.cart.lines).toEqual([]);
  });

  it('enforces variants, stock and caps quantities to availability', async () => {
    const c = await browserClient(app);
    expect((await add(c, 'var')).status).toBe(400); // variant required
    expect((await add(c, 'var', 1, 1)).status).toBe(409); // out-of-stock variant
    const capped = await add(c, 'scarce', 5);
    expect(capped.body.capped).toBe(true);
    expect(capped.body.cart.lines[0]).toMatchObject({ quantity: 3, maxQuantity: 3 });
    const again = await add(c, 'scarce', 1);
    expect(again.body.cart.lines[0].quantity).toBe(3);
    expect((await add(c, 'simple', 25)).status).toBe(400); // over the per-line maximum
  });

  it('updates quantities, saves for later and removes items', async () => {
    const c = await browserClient(app);
    const line = (await add(c, 'simple', 1)).body.cart.lines[0];
    await add(c, 'sale', 1);
    expect((await c.patch(`/api/cart/items/${line.id}`, { quantity: 4 })).body.cart.lines.find((l: { id: string }) => l.id === line.id).quantity).toBe(4);
    const saved = (await c.patch(`/api/cart/items/${line.id}`, { savedForLater: true })).body.cart;
    expect(saved.saved.map((l: { id: string }) => l.id)).toEqual([line.id]);
    expect(saved.totals.subtotal).toBe('15000.00'); // saved items excluded, sale price used
    const back = (await c.patch(`/api/cart/items/${line.id}`, { savedForLater: false })).body.cart;
    expect(back.totals.subtotal).toBe('55000.00');
    const removed = await c.agent.delete(`/api/cart/items/${line.id}`).set('x-csrf-token', c.csrf);
    expect(removed.body.cart.lines).toHaveLength(1);
    const other = await browserClient(app);
    await add(other, 'simple');
    expect((await other.agent.delete(`/api/cart/items/${line.id}`).set('x-csrf-token', other.csrf)).status).toBe(404);
  });

  it('re-prices from the live catalog and flags stock and availability problems', async () => {
    await product('volatile', { price: 8000, stock: 6 });
    const c = await browserClient(app);
    await add(c, 'volatile', 5);
    await prisma.product.update({ where: { id: P.volatile!.id }, data: { salePrice: 6000 } });
    await refreshProductDenormalized(prisma, P.volatile!.id);
    expect((await c.get('/api/cart')).body.cart.totals.subtotal).toBe('30000.00');

    await prisma.inventory.update({ where: { productId: P.volatile!.id }, data: { onHand: 2 } });
    const reduced = (await c.get('/api/cart')).body.cart;
    expect(reduced.lines[0].quantity).toBe(2);
    expect(reduced.notices[0]).toMatch(/Only 2/);
    expect(reduced.canCheckout).toBe(true);

    await prisma.inventory.update({ where: { productId: P.volatile!.id }, data: { onHand: 0 } });
    const oos = (await c.get('/api/cart')).body.cart;
    expect(oos.lines[0].issue).toBe('out_of_stock');
    expect(oos.canCheckout).toBe(false);
    expect(oos.totals.subtotal).toBe('0.00');

    await prisma.inventory.update({ where: { productId: P.volatile!.id }, data: { onHand: 5 } });
    await prisma.product.update({ where: { id: P.volatile!.id }, data: { isPublished: false } });
    expect((await c.get('/api/cart')).body.cart.lines[0].issue).toBe('unavailable');
  });
});

describe('coupons (MySQL)', () => {
  it('validates codes server-side and re-checks them as the cart changes', async () => {
    const c = await browserClient(app);
    const line = (await add(c, 'simple', 1)).body.cart.lines[0];
    expect((await c.post('/api/cart/coupon', { code: 'NOPE-NOT-REAL' })).status).toBe(400);
    const low = await c.post('/api/cart/coupon', { code: `pct${RUN}` });
    expect(low.status).toBe(400);
    expect(low.body.error.message).toMatch(/15,000/);
    expect((await c.post('/api/cart/coupon', { code: `ONCE${RUN}` })).body.error.message).toMatch(/usage limit/);

    await c.patch(`/api/cart/items/${line.id}`, { quantity: 2 });
    const ok = (await c.post('/api/cart/coupon', { code: `pct${RUN}` })).body.cart;
    expect(ok).toMatchObject({ coupon: { code: `PCT${RUN}`.toUpperCase() }, couponIssue: null, totals: { discount: '2000.00', total: '18000.00' } });

    const dropped = (await c.patch(`/api/cart/items/${line.id}`, { quantity: 1 })).body.cart;
    expect(dropped.couponIssue).toMatch(/15,000/);
    expect(dropped.totals.discount).toBe('0.00');

    const cleared = await c.agent.delete('/api/cart/coupon').set('x-csrf-token', c.csrf);
    expect(cleared.body.cart.coupon).toBeNull();
  });
});

describe('checkout quote (MySQL)', () => {
  it('prices delivery from configured zones with city overrides and free thresholds', async () => {
    const c = await browserClient(app);
    await add(c, 'simple', 1);
    const q = await c.post('/api/checkout/quote', { contact, deliveryMethod: 'DELIVERY', address: address('Kano') });
    expect(q.status).toBe(200);
    expect(q.body).toMatchObject({ problems: [], shipping: { method: 'DELIVERY', fee: '4000.00', etaDays: { min: 2, max: 4 } }, totals: { total: '14000.00' } });
    const city = await c.post('/api/checkout/quote', { contact, deliveryMethod: 'DELIVERY', address: address('Kano', 'nassarawa') });
    expect(city.body.shipping.fee).toBe('3000.00');

    const none = await c.post('/api/checkout/quote', { contact, deliveryMethod: 'DELIVERY', address: address('Zamfara') });
    expect(none.body.problems.join(' ')).toMatch(/don't currently deliver to Zamfara/);

    const pickup = await c.post('/api/checkout/quote', { contact, deliveryMethod: 'PICKUP', pickupLocationId: pickupId });
    expect(pickup.body).toMatchObject({ problems: [], shipping: { method: 'PICKUP', fee: '0.00' }, totals: { total: '10000.00' } });

    expect((await c.post('/api/checkout/quote', { contact, deliveryMethod: 'DIGITAL' })).body.problems.join(' ')).toMatch(/physical items/);
    expect((await c.post('/api/checkout/quote', { contact, deliveryMethod: 'DELIVERY' })).status).toBe(400);

    // Contact email recorded for abandoned-cart recovery.
    const cartRow = await prisma.cart.findFirst({ where: { email: contact.email }, orderBy: { updatedAt: 'desc' } });
    expect(cartRow).not.toBeNull();
  });

  it('applies free-delivery thresholds and free-shipping coupons', async () => {
    const c = await browserClient(app);
    await add(c, 'pricey', 1);
    const over = await c.post('/api/checkout/quote', { contact, deliveryMethod: 'DELIVERY', address: address('Kano') });
    expect(over.body.shipping).toMatchObject({ fee: '0.00', freeApplied: true });

    const d = await browserClient(app);
    await add(d, 'simple', 1);
    await d.post('/api/cart/coupon', { code: `SHIP${RUN}` });
    const free = await d.post('/api/checkout/quote', { contact, deliveryMethod: 'DELIVERY', address: address('Kano') });
    expect(free.body.totals).toMatchObject({ shipping: '0.00', total: '10000.00', freeShipping: true });
  });

  it('uses digital delivery for digital-only carts and blocks checkout on cart problems', async () => {
    const c = await browserClient(app);
    await add(c, 'digital', 1);
    const q = await c.post('/api/checkout/quote', { contact, deliveryMethod: 'DIGITAL' });
    expect(q.body).toMatchObject({ problems: [], shipping: { method: 'DIGITAL', fee: '0.00' } });

    const e = await browserClient(app);
    await add(e, 'scarce', 1);
    await prisma.inventory.update({ where: { productId: P.scarce!.id }, data: { onHand: 0 } });
    const bad = await e.post('/api/checkout/quote', { contact, deliveryMethod: 'PICKUP', pickupLocationId: pickupId });
    expect(bad.body.problems.join(' ')).toMatch(/unavailable or out of stock/);
    await prisma.inventory.update({ where: { productId: P.scarce!.id }, data: { onHand: 3 } });
  });

  it('reports pickup locations and honest payment availability', async () => {
    const res = await request(app).get('/api/checkout/options');
    expect(res.body.pickupLocations.map((p: { id: string }) => p.id)).toContain(pickupId);
    expect(res.body.deliveryStates).toContain('Kano');
    expect(['live', 'test', 'unconfigured']).toContain(res.body.payment.paystack);
    expect(typeof res.body.payment.bankTransfer).toBe('boolean');
  });
});

describe('cart merge on sign-in (MySQL)', () => {
  it('merges guest items into the account cart, summing and capping quantities', async () => {
    const email = uniqueEmail('merge');
    const owner = await browserClient(app);
    await registerVerified(owner, { firstName: 'M', lastName: 'G', email, password: PASSWORD });
    await add(owner, 'scarce', 2);
    await add(owner, 'sale', 1);

    const guest = await browserClient(app);
    await add(guest, 'scarce', 2);
    await add(guest, 'simple', 3);
    const guestCartCount = await prisma.cart.count({ where: { userId: null } });

    const login = await guest.post('/api/auth/login', { email, password: PASSWORD });
    expect(login.status).toBe(200);
    expect(String(login.headers['set-cookie'])).toMatch(/sc_cart=;/);
    const merged = (await guest.get('/api/cart')).body.cart;
    const qty = Object.fromEntries(merged.lines.map((l: { productId: string; quantity: number }) => [l.productId, l.quantity]));
    expect(qty[P.scarce!.id]).toBe(3); // 2 + 2 capped to stock 3
    expect(qty[P.simple!.id]).toBe(3);
    expect(qty[P.sale!.id]).toBe(1);
    expect(await prisma.cart.count({ where: { userId: null } })).toBe(guestCartCount - 1);
    // The other signed-in device sees the same cart.
    expect((await owner.get('/api/cart')).body.cart.itemCount).toBe(7);
  });
});

describe('wishlist, addresses and orders (MySQL)', () => {
  async function signedIn() {
    const c = await browserClient(app);
    await registerVerified(c, { firstName: 'W', lastName: 'L', email: uniqueEmail('acct'), password: PASSWORD });
    return c;
  }

  it('requires sign-in and manages wishlist items idempotently', async () => {
    expect((await request(app).get('/api/wishlist')).status).toBe(401);
    const c = await signedIn();
    expect((await c.post('/api/wishlist', { productId: P.simple!.id })).status).toBe(201);
    expect((await c.post('/api/wishlist', { productId: P.simple!.id })).status).toBe(201);
    await c.post('/api/wishlist', { productId: P.sale!.id });
    expect((await c.get('/api/wishlist')).body.productIds.sort()).toEqual([P.simple!.id, P.sale!.id].sort());
    expect((await c.get('/api/account/wishlist')).body.products).toHaveLength(2);
    await c.agent.delete(`/api/wishlist/${P.simple!.id}`).set('x-csrf-token', c.csrf);
    expect((await c.get('/api/wishlist')).body.productIds).toEqual([P.sale!.id]);
    expect((await c.post('/api/wishlist', { productId: 'cnotarealproductid000' })).status).toBe(400);
  });

  it('keeps exactly one default address and protects other users’ addresses', async () => {
    const c = await signedIn();
    const first = (await c.post('/api/account/addresses', { ...address('Lagos'), label: 'Home' })).body.address;
    expect(first.isDefault).toBe(true);
    const second = (await c.post('/api/account/addresses', { ...address('Kano'), isDefault: true })).body.address;
    let list = (await c.get('/api/account/addresses')).body.addresses;
    expect(list.filter((a: { isDefault: boolean }) => a.isDefault).map((a: { id: string }) => a.id)).toEqual([second.id]);

    expect((await c.post('/api/account/addresses', { ...address('Atlantis') })).status).toBe(400);

    const intruder = await signedIn();
    expect((await intruder.agent.put(`/api/account/addresses/${first.id}`).set('x-csrf-token', intruder.csrf).send(address('Oyo'))).status).toBe(404);
    expect((await intruder.agent.delete(`/api/account/addresses/${first.id}`).set('x-csrf-token', intruder.csrf)).status).toBe(404);

    await c.agent.delete(`/api/account/addresses/${second.id}`).set('x-csrf-token', c.csrf);
    list = (await c.get('/api/account/addresses')).body.addresses;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: first.id, isDefault: true });
  });

  it('lists the customer’s own orders (none yet)', async () => {
    const c = await signedIn();
    const res = await c.get('/api/account/orders');
    expect(res.status).toBe(200);
    expect(res.body.orders).toEqual([]);
  });
});
