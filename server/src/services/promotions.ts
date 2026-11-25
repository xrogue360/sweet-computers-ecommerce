import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { allCategories } from './catalog/categories';

/**
 * Automatic promotions (no code needed) that target products and/or categories (a category
 * includes its subcategories). Evaluated live on every cart view and checkout quote, so
 * start/end dates take effect without any scheduled job. The best single promotion per
 * cart line wins (highest discount, then priority) — promotions never stack on each other.
 * A read-through cache keeps this cheap; admin edits invalidate it.
 */

export interface ActivePromotion {
  id: string;
  name: string;
  discountType: 'PERCENTAGE' | 'FIXED' | 'FREE_SHIPPING';
  value: Prisma.Decimal;
  priority: number;
  productIds: Set<string>;
  categoryIds: Set<string>;
}

type CachedPromotion = ActivePromotion & { startsAt: Date | null; endsAt: Date | null };
let cache: { at: number; promos: CachedPromotion[] } | null = null;
const TTL = 30_000;

export function invalidatePromotionCache() {
  cache = null;
}

export async function activePromotions(now = new Date()): Promise<ActivePromotion[]> {
  if (!cache || Date.now() - cache.at > TTL) {
    const rows = await prisma.promotion.findMany({
      where: { isActive: true },
      include: { products: { select: { productId: true } }, categories: { select: { categoryId: true } } },
    });
    cache = {
      at: Date.now(),
      promos: rows.map((r) => ({
        id: r.id,
        name: r.name,
        discountType: r.discountType,
        value: r.value,
        priority: r.priority,
        productIds: new Set(r.products.map((p) => p.productId)),
        categoryIds: new Set(r.categories.map((c) => c.categoryId)),
        // Date window is filtered on read, so the cache stays correct as time passes.
        startsAt: r.startsAt,
        endsAt: r.endsAt,
      })),
    };
  }
  return cache.promos.filter(
    (p) => (!p.startsAt || p.startsAt <= now) && (!p.endsAt || p.endsAt > now),
  );
}

/** Category ids for a product including all ancestors (so a "Computers" promotion covers Laptops). */
export async function withAncestors(categoryIds: string[]): Promise<Set<string>> {
  const rows = await allCategories();
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out = new Set<string>();
  for (const id of categoryIds) {
    for (let c = byId.get(id), d = 0; c && d < 10; c = c.parentId ? byId.get(c.parentId) : undefined, d++) out.add(c.id);
  }
  return out;
}

export interface LinePromotion {
  promotionId: string;
  name: string;
  /** Discount for the whole line (unit discount × quantity), never more than the line total. */
  discount: Prisma.Decimal;
  freeShipping: boolean;
}

/** Best promotion for one cart line at its current unit price. */
export function bestPromotion(
  promos: ActivePromotion[],
  line: { productId: string; categoryIds: Set<string>; unitPrice: Prisma.Decimal; quantity: number },
): LinePromotion | null {
  let best: { p: ActivePromotion; discount: Prisma.Decimal } | null = null;
  const lineTotal = line.unitPrice.times(line.quantity);
  for (const p of promos) {
    const applies = p.productIds.has(line.productId) || [...line.categoryIds].some((c) => p.categoryIds.has(c));
    if (!applies) continue;
    let discount =
      p.discountType === 'PERCENTAGE'
        ? lineTotal.times(Prisma.Decimal.min(p.value, 100)).div(100)
        : p.discountType === 'FIXED'
          ? Prisma.Decimal.min(p.value, line.unitPrice).times(line.quantity)
          : new Prisma.Decimal(0);
    discount = Prisma.Decimal.min(discount.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP), lineTotal);
    if (
      !best ||
      discount.gt(best.discount) ||
      (discount.eq(best.discount) && (p.discountType === 'FREE_SHIPPING' || p.priority > best.p.priority))
    ) {
      best = { p, discount };
    }
  }
  if (!best) return null;
  return { promotionId: best.p.id, name: best.p.name, discount: best.discount, freeShipping: best.p.discountType === 'FREE_SHIPPING' };
}

/** Label for a product page badge, e.g. "10% off" — shown only while a promotion applies. */
export async function promotionLabelFor(productId: string, categoryIds: string[]): Promise<{ name: string; label: string } | null> {
  const promos = await activePromotions();
  if (!promos.length) return null;
  const cats = await withAncestors(categoryIds);
  const matching = promos
    .filter((p) => p.productIds.has(productId) || [...cats].some((c) => p.categoryIds.has(c)))
    .sort((a, b) => b.priority - a.priority);
  const p = matching[0];
  if (!p) return null;
  const label =
    p.discountType === 'PERCENTAGE'
      ? `${p.value.toNumber()}% off in cart`
      : p.discountType === 'FIXED'
        ? `₦${p.value.toNumber().toLocaleString('en-NG')} off each in cart`
        : 'Free delivery';
  return { name: p.name, label };
}
