import { Router, type Request } from 'express';
import { Prisma } from '@prisma/client';
import {
  addItemSchema,
  checkoutQuoteSchema,
  couponSchema,
  shippingEstimateSchema,
  updateItemSchema,
  type CheckoutOptionsDTO,
  type QuoteDTO,
} from '@shared/cart';
import { paystackMode } from '../config/env';
import { prisma } from '../lib/prisma';
import { badRequest } from '../lib/errors';
import { parse } from '../middleware/validate';
import { rateLimit } from '../middleware/rateLimit';
import { requireAuth } from '../auth/middleware';
import { getPublicSettings } from '../services/settings';
import { addItem, applyCoupon, buildCartView, ensureCart, findCart, removeCoupon, removeItem, updateItem } from '../services/cart/cart';
import { computeQuote } from '../services/orders/quote';
import { DIGITAL_OPTION, deliverableStates, deliveryOption } from '../services/cart/shipping';
import { visibleWhere } from '../services/catalog/listing';

export const cartRouter = Router();

const ctx = (req: Request) => ({
  userId: req.user?.id ?? null,
  email: req.user?.email ?? null,
});

cartRouter.get('/cart', async (req, res) => {
  const cart = await findCart(req);
  res.json({ cart: await buildCartView(cart?.id ?? null, ctx(req)) });
});

cartRouter.post('/cart/items', rateLimit({ name: 'cart-add', max: 120, windowSeconds: 60 }), async (req, res) => {
  const input = parse(addItemSchema, req.body);
  const cart = await ensureCart(req, res);
  const result = await addItem(cart.id, input);
  res.status(201).json({ cart: await buildCartView(cart.id, ctx(req)), capped: result.capped });
});

cartRouter.patch('/cart/items/:id', async (req, res) => {
  const input = parse(updateItemSchema, req.body);
  const cart = await findCart(req);
  if (!cart) throw badRequest('Your cart is empty.');
  await updateItem(cart.id, String(req.params.id), input);
  res.json({ cart: await buildCartView(cart.id, ctx(req)) });
});

cartRouter.delete('/cart/items/:id', async (req, res) => {
  const cart = await findCart(req);
  if (!cart) throw badRequest('Your cart is empty.');
  await removeItem(cart.id, String(req.params.id));
  res.json({ cart: await buildCartView(cart.id, ctx(req)) });
});

cartRouter.post('/cart/coupon', rateLimit({ name: 'coupon', max: 20, windowSeconds: 600 }), async (req, res) => {
  const { code } = parse(couponSchema, req.body);
  const cart = await findCart(req);
  if (!cart) throw badRequest('Add items to your cart before applying a coupon.');
  await applyCoupon(cart.id, code, { ...ctx(req), email: req.user?.email ?? cart.email });
  res.json({ cart: await buildCartView(cart.id, ctx(req)) });
});

cartRouter.delete('/cart/coupon', async (req, res) => {
  const cart = await findCart(req);
  if (cart) await removeCoupon(cart.id);
  res.json({ cart: await buildCartView(cart?.id ?? null, ctx(req)) });
});

/** Delivery estimate for the cart page (state/city → fee + ETA), from admin-configured zones only. */
cartRouter.post('/cart/estimate', async (req, res) => {
  const { state, city } = parse(shippingEstimateSchema, req.body);
  const cart = await findCart(req);
  const view = await buildCartView(cart?.id ?? null, ctx(req));
  const after = new Prisma.Decimal(view.totals.subtotal).minus(view.totals.discount);
  const option = view.hasPhysical ? await deliveryOption(state, city, after) : DIGITAL_OPTION;
  res.json({ option, available: Boolean(option) });
});

// ── Checkout ──

cartRouter.get('/checkout/options', async (_req, res) => {
  const [pickups, states, settings] = await Promise.all([
    prisma.pickupLocation.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, address: true, city: true, state: true, phone: true, openingHours: true },
    }),
    deliverableStates(),
    getPublicSettings(),
  ]);
  const bank = settings['bank.transfer'];
  const body: CheckoutOptionsDTO = {
    pickupLocations: pickups,
    deliveryStates: states,
    // Payment availability is reported honestly; nothing is enabled that isn't configured.
    payment: {
      paystack: paystackMode(),
      bankTransfer: Boolean(bank?.enabled && bank.bankName && bank.accountName && bank.accountNumber),
    },
  };
  res.json(body);
});

/** Authoritative checkout quote (see computeQuote). Does not create an order or reserve stock. */
cartRouter.post('/checkout/quote', rateLimit({ name: 'quote', max: 60, windowSeconds: 600 }), async (req, res) => {
  const input = parse(checkoutQuoteSchema, req.body);
  const { cartId: _cartId, ...body } = await computeQuote(req, input);
  res.json(body satisfies QuoteDTO);
});

// ── Wishlist (signed-in customers) ──

cartRouter.get('/wishlist', requireAuth, async (req, res) => {
  const rows = await prisma.wishlistItem.findMany({
    where: { userId: req.user!.id, product: await visibleWhere() },
    orderBy: { createdAt: 'desc' },
    select: { productId: true },
  });
  res.json({ productIds: rows.map((r) => r.productId) });
});

cartRouter.post('/wishlist', requireAuth, async (req, res) => {
  const { productId } = parse(addItemSchema.pick({ productId: true }), req.body);
  const exists = await prisma.product.findFirst({ where: { AND: [await visibleWhere(), { id: productId }] }, select: { id: true } });
  if (!exists) throw badRequest('This product is no longer available.');
  const count = await prisma.wishlistItem.count({ where: { userId: req.user!.id } });
  if (count >= 200) throw badRequest('Your wishlist is full (200 items). Remove some items first.');
  await prisma.wishlistItem.upsert({
    where: { userId_productId: { userId: req.user!.id, productId } },
    update: {},
    create: { userId: req.user!.id, productId },
  });
  res.status(201).json({ ok: true });
});

cartRouter.delete('/wishlist/:productId', requireAuth, async (req, res) => {
  await prisma.wishlistItem.deleteMany({ where: { userId: req.user!.id, productId: String(req.params.productId) } });
  res.json({ ok: true });
});
