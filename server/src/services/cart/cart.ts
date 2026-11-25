import type { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { MAX_DIGITAL_QTY, MAX_LINE_QTY, type AddItemInput, type CartDTO, type CartLineDTO } from '@shared/cart';
import { isProd } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { badRequest, conflict, notFound } from '../../lib/errors';
import { hashToken, randomToken } from '../../lib/crypto';
import { effectivePrice } from '../catalog/denormalize';
import { stockOf } from '../catalog/serialize';
import { visibleWhere } from '../catalog/listing';
import { computeTotals, evaluateCoupon } from './pricing';
import { activePromotions, bestPromotion, withAncestors } from '../promotions';

/**
 * Carts live in MySQL. Signed-in customers have one cart (Cart.userId); guests are identified
 * by an HttpOnly random cookie whose HMAC is stored (Cart.guestTokenHash). Cart lines never
 * store prices — every view recalculates from the live catalog, so the server is authoritative.
 */
export const CART_COOKIE = 'sc_cart';
const GUEST_TTL_MS = 60 * 24 * 60 * 60 * 1000;

const inventorySelect = { onHand: true, reserved: true, lowStockThreshold: true, trackInventory: true } as const;
const lineInclude = {
  product: {
    select: {
      id: true, slug: true, title: true, sku: true, type: true, isPublished: true, hasVariants: true,
      regularPrice: true, salePrice: true,
      inventory: { select: inventorySelect },
      images: { where: { isScreenshot: false }, orderBy: { sortOrder: 'asc' }, take: 1, select: { url: true, alt: true } },
      categories: { orderBy: { isPrimary: 'desc' }, select: { categoryId: true, category: { select: { slug: true } } } },
    },
  },
  variant: {
    select: { id: true, sku: true, name: true, isActive: true, regularPrice: true, salePrice: true, imageUrl: true, inventory: { select: inventorySelect } },
  },
} satisfies Prisma.CartItemInclude;

type LineRow = Prisma.CartItemGetPayload<{ include: typeof lineInclude }>;

// ── Locating carts ──

export async function findCart(req: Request) {
  if (req.user) return prisma.cart.findUnique({ where: { userId: req.user.id } });
  const token = req.cookies?.[CART_COOKIE] as string | undefined;
  if (!token || token.length > 100) return null;
  return prisma.cart.findUnique({ where: { guestTokenHash: hashToken(token) } });
}

export async function ensureCart(req: Request, res: Response) {
  const existing = await findCart(req);
  if (existing) return existing;
  if (req.user) {
    return prisma.cart.upsert({ where: { userId: req.user.id }, update: {}, create: { userId: req.user.id } });
  }
  const token = randomToken();
  const cart = await prisma.cart.create({ data: { guestTokenHash: hashToken(token) } });
  res.cookie(CART_COOKIE, token, { httpOnly: true, secure: isProd, sameSite: 'lax', path: '/', maxAge: GUEST_TTL_MS });
  return cart;
}

const touch = (cartId: string) => prisma.cart.update({ where: { id: cartId }, data: { lastActivityAt: new Date() } });

// ── Line evaluation ──

interface Evaluated {
  dto: CartLineDTO;
  unit: Prisma.Decimal;
  /** quantity the customer will actually get (capped to stock) */
  quantity: number;
}

type Inv = { onHand: number; reserved: number; lowStockThreshold: number; trackInventory: boolean } | null;

/**
 * Max purchasable quantity: the per-line cap, limited by real available stock (onHand − reserved)
 * for tracked physical items. Note stockOf() hides exact counts for display; this uses the raw numbers.
 */
export function quantityCap(inv: Inv, type: 'PHYSICAL' | 'DIGITAL'): number {
  if (type === 'DIGITAL') return MAX_DIGITAL_QTY;
  if (inv && !inv.trackInventory) return MAX_LINE_QTY;
  if (!inv) return 0;
  return Math.min(MAX_LINE_QTY, Math.max(0, inv.onHand - inv.reserved));
}

function evaluateLine(row: LineRow, visibleIds: Set<string>): Evaluated {
  const p = row.product;
  const v = row.variant;
  const priceSource = v ?? p;
  const { price, onSale } = effectivePrice(priceSource.regularPrice, priceSource.salePrice);
  const inv = v ? v.inventory : p.inventory;
  const stock = stockOf(inv, p.type);
  const maxQuantity = quantityCap(inv, p.type);

  let issue: CartLineDTO['issue'] = null;
  const unavailable = !visibleIds.has(p.id) || (p.hasVariants && (!v || !v.isActive)) || (!p.hasVariants && Boolean(v));
  if (unavailable) issue = 'unavailable';
  else if (stock.status === 'out_of_stock') issue = 'out_of_stock';
  else if (row.quantity > maxQuantity) issue = 'insufficient_stock';

  const quantity = issue === 'insufficient_stock' ? maxQuantity : row.quantity;
  return {
    unit: price,
    quantity,
    dto: {
      id: row.id,
      productId: p.id,
      variantId: v?.id ?? null,
      slug: p.slug,
      title: p.title,
      variantName: v?.name ?? null,
      sku: v?.sku ?? p.sku,
      image: v?.imageUrl ? { url: v.imageUrl, alt: v.name } : p.images[0] ?? null,
      categorySlug: p.categories[0]?.category.slug ?? null,
      type: p.type,
      unitPrice: price.toFixed(2),
      compareAtPrice: onSale ? priceSource.regularPrice.toFixed(2) : null,
      quantity: row.quantity,
      lineTotal: price.times(row.quantity).toFixed(2),
      maxQuantity,
      stock,
      savedForLater: row.savedForLater,
      issue,
      promotion: null,
    },
  };
}

const EMPTY: CartDTO = {
  id: null,
  lines: [],
  saved: [],
  itemCount: 0,
  coupon: null,
  couponIssue: null,
  totals: computeTotals({ subtotal: new Prisma.Decimal(0), discount: new Prisma.Decimal(0), shipping: null, freeShipping: false }),
  hasPhysical: false,
  canCheckout: false,
  promotions: [],
  couponDiscount: '0.00',
  notices: [],
};

export async function couponUsage(couponId: string, userId: string | null | undefined, email: string | null | undefined) {
  const or: Prisma.CouponRedemptionWhereInput[] = [];
  if (userId) or.push({ userId });
  if (email) or.push({ email });
  if (!or.length) return 0;
  return prisma.couponRedemption.count({ where: { couponId, OR: or } });
}

/**
 * Builds the authoritative cart view. Quantities above available stock are capped in the DB
 * (with a notice) so the customer always sees what they can actually buy.
 */
export async function buildCartView(cartId: string | null, ctx: { userId?: string | null; email?: string | null } = {}): Promise<CartDTO> {
  if (!cartId) return EMPTY;
  const cart = await prisma.cart.findUnique({
    where: { id: cartId },
    include: { items: { include: lineInclude, orderBy: { createdAt: 'asc' } } },
  });
  if (!cart) return EMPTY;

  const visible = await prisma.product.findMany({
    where: { AND: [await visibleWhere(), { id: { in: cart.items.map((i) => i.productId) } }] },
    select: { id: true },
  });
  const visibleIds = new Set(visible.map((v) => v.id));
  const notices: string[] = [];
  const evaluated = cart.items.map((row) => evaluateLine(row, visibleIds));

  // Persist stock caps so the cart and checkout agree.
  for (const e of evaluated) {
    if (!e.dto.savedForLater && e.dto.issue === 'insufficient_stock' && e.quantity > 0) {
      await prisma.cartItem.update({ where: { id: e.dto.id }, data: { quantity: e.quantity } });
      notices.push(`Only ${e.quantity} of “${e.dto.title}” ${e.quantity === 1 ? 'is' : 'are'} available, so we updated your quantity.`);
      e.dto.quantity = e.quantity;
      e.dto.lineTotal = e.unit.times(e.quantity).toFixed(2);
      e.dto.issue = null;
    }
  }

  const active = evaluated.filter((e) => !e.dto.savedForLater);
  const purchasable = active.filter((e) => !e.dto.issue);
  const subtotal = purchasable.reduce((sum, e) => sum.plus(e.unit.times(e.dto.quantity)), new Prisma.Decimal(0));

  // Automatic promotions: best single promotion per line (never stacked with each other).
  const promos = await activePromotions();
  let promoDiscount = new Prisma.Decimal(0);
  let freeShipping = false;
  const appliedPromos = new Map<string, Prisma.Decimal>();
  if (promos.length) {
    const rowsById = new Map(cart.items.map((r) => [r.id, r]));
    for (const e of purchasable) {
      const row = rowsById.get(e.dto.id)!;
      const cats = await withAncestors(row.product.categories.map((c) => c.categoryId));
      const best = bestPromotion(promos, { productId: row.productId, categoryIds: cats, unitPrice: e.unit, quantity: e.dto.quantity });
      if (!best) continue;
      e.dto.promotion = { name: best.name, discount: best.discount.toFixed(2) };
      promoDiscount = promoDiscount.plus(best.discount);
      if (best.freeShipping) freeShipping = true;
      appliedPromos.set(best.name, (appliedPromos.get(best.name) ?? new Prisma.Decimal(0)).plus(best.discount));
    }
  }

  let coupon: CartDTO['coupon'] = null;
  let couponIssue: string | null = null;
  let couponDiscount = new Prisma.Decimal(0);
  if (cart.couponCode) {
    const c = await prisma.coupon.findUnique({ where: { code: cart.couponCode } });
    if (!c) {
      couponIssue = 'This coupon is no longer available.';
    } else {
      coupon = { code: c.code, description: c.description, discountType: c.discountType };
      if (!c.stackable && appliedPromos.size > 0) {
        // Invalid stacking is refused rather than silently combined.
        couponIssue = 'This coupon can’t be combined with the promotion already applied to your cart.';
      } else {
        const r = evaluateCoupon(c, { subtotal: subtotal.minus(promoDiscount), usedByCustomer: await couponUsage(c.id, ctx.userId, ctx.email ?? cart.email) });
        if (r.ok) {
          couponDiscount = r.discount;
          if (r.freeShipping) freeShipping = true;
        } else couponIssue = r.reason;
      }
    }
  }
  const discount = promoDiscount.plus(couponDiscount);

  return {
    id: cart.id,
    lines: active.map((e) => e.dto),
    saved: evaluated.filter((e) => e.dto.savedForLater).map((e) => e.dto),
    itemCount: purchasable.reduce((n, e) => n + e.dto.quantity, 0),
    coupon,
    couponIssue,
    promotions: [...appliedPromos].map(([name, amount]) => ({ name, amount: amount.toFixed(2) })),
    couponDiscount: couponDiscount.toFixed(2),
    totals: computeTotals({ subtotal, discount, shipping: null, freeShipping }),
    hasPhysical: purchasable.some((e) => e.dto.type === 'PHYSICAL'),
    canCheckout: active.length > 0 && active.every((e) => !e.dto.issue),
    notices,
  };
}

// ── Mutations ──

/** Validates the product/variant is sellable and returns the quantity cap. */
async function sellable(productId: string, variantId: string | null | undefined) {
  const p = await prisma.product.findFirst({
    where: { AND: [await visibleWhere(), { id: productId }] },
    select: {
      id: true, type: true, hasVariants: true, title: true,
      inventory: { select: inventorySelect },
      variants: { where: { id: variantId ?? '__none__', isActive: true }, select: { id: true, inventory: { select: inventorySelect } } },
    },
  });
  if (!p) throw notFound('This product is no longer available.');
  if (p.hasVariants && !variantId) throw badRequest('Please choose an option (for example size or colour) first.', { variantId: ['Choose an option'] });
  if (!p.hasVariants && variantId) throw badRequest('This product has no options.');
  const variant = variantId ? p.variants[0] : null;
  if (variantId && !variant) throw notFound('That option is no longer available.');
  const max = quantityCap(variant ? variant.inventory : p.inventory, p.type);
  if (max <= 0) throw conflict(`“${p.title}” is out of stock.`);
  return { product: p, max };
}

async function findLine(cartId: string, productId: string, variantId: string | null) {
  // MySQL treats NULLs as distinct in unique indexes, so look up explicitly.
  return prisma.cartItem.findFirst({ where: { cartId, productId, variantId } });
}

export async function addItem(cartId: string, input: AddItemInput & { quantity: number }) {
  const variantId = input.variantId ?? null;
  const { max } = await sellable(input.productId, variantId);
  const existing = await findLine(cartId, input.productId, variantId);
  const wanted = (existing && !existing.savedForLater ? existing.quantity : 0) + input.quantity;
  const quantity = Math.min(wanted, max);
  if (existing) {
    await prisma.cartItem.update({ where: { id: existing.id }, data: { quantity, savedForLater: false } });
  } else {
    await prisma.cartItem.create({ data: { cartId, productId: input.productId, variantId, quantity } });
  }
  await touch(cartId);
  return { capped: quantity < wanted, quantity };
}

export async function updateItem(cartId: string, itemId: string, data: { quantity?: number; savedForLater?: boolean }) {
  const item = await prisma.cartItem.findFirst({ where: { id: itemId, cartId } });
  if (!item) throw notFound('That item is no longer in your cart.');
  const next: Prisma.CartItemUpdateInput = {};
  if (data.savedForLater !== undefined) next.savedForLater = data.savedForLater;
  if (data.quantity !== undefined) {
    const { max } = await sellable(item.productId, item.variantId);
    next.quantity = Math.min(data.quantity, max);
  }
  await prisma.cartItem.update({ where: { id: item.id }, data: next });
  await touch(cartId);
}

export async function removeItem(cartId: string, itemId: string) {
  const { count } = await prisma.cartItem.deleteMany({ where: { id: itemId, cartId } });
  if (!count) throw notFound('That item is no longer in your cart.');
  await touch(cartId);
}

export async function applyCoupon(cartId: string, code: string, ctx: { userId?: string | null; email?: string | null }) {
  const c = await prisma.coupon.findUnique({ where: { code } });
  if (!c) throw badRequest('That coupon code isn’t valid.', { code: ['That coupon code isn’t valid.'] });
  const view = await buildCartView(cartId, ctx);
  if (!c.stackable && view.promotions.length) {
    const msg = 'This coupon can’t be combined with the promotion already applied to your cart.';
    throw badRequest(msg, { code: [msg] });
  }
  const r = evaluateCoupon(c, {
    subtotal: view.promotions.reduce((d, p) => d.minus(p.amount), new Prisma.Decimal(view.totals.subtotal)),
    usedByCustomer: await couponUsage(c.id, ctx.userId, ctx.email),
  });
  if (!r.ok) throw badRequest(r.reason, { code: [r.reason] });
  await prisma.cart.update({ where: { id: cartId }, data: { couponCode: c.code, lastActivityAt: new Date() } });
}

export async function removeCoupon(cartId: string) {
  await prisma.cart.update({ where: { id: cartId }, data: { couponCode: null } });
}

/**
 * Merges the guest cart (cookie) into the signed-in user's cart after login/registration.
 * Quantities are summed and capped; stock caps are re-applied on the next view. Safe to call
 * when there is no guest cart.
 */
export async function mergeGuestCart(req: Request, res: Response, userId: string) {
  const token = req.cookies?.[CART_COOKIE] as string | undefined;
  if (!token) return;
  res.clearCookie(CART_COOKIE, { path: '/' });
  const guest = await prisma.cart.findUnique({ where: { guestTokenHash: hashToken(token) }, include: { items: true } });
  if (!guest) return;

  await prisma.$transaction(async (tx) => {
    const userCart = await tx.cart.upsert({ where: { userId }, update: {}, create: { userId } });
    for (const item of guest.items) {
      const existing = await tx.cartItem.findFirst({ where: { cartId: userCart.id, productId: item.productId, variantId: item.variantId } });
      if (existing) {
        // Sum the active (not saved-for-later) quantities; if both were saved, keep it saved.
        const activeSum = (existing.savedForLater ? 0 : existing.quantity) + (item.savedForLater ? 0 : item.quantity);
        await tx.cartItem.update({
          where: { id: existing.id },
          data: {
            quantity: Math.min(MAX_LINE_QTY, activeSum > 0 ? activeSum : Math.max(existing.quantity, item.quantity)),
            savedForLater: activeSum === 0,
          },
        });
      } else {
        await tx.cartItem.create({
          data: { cartId: userCart.id, productId: item.productId, variantId: item.variantId, quantity: item.quantity, savedForLater: item.savedForLater },
        });
      }
    }
    await tx.cart.update({
      where: { id: userCart.id },
      data: { couponCode: userCart.couponCode ?? guest.couponCode, email: userCart.email ?? guest.email, lastActivityAt: new Date() },
    });
    await tx.cart.delete({ where: { id: guest.id } });
  });
}
