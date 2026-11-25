import { Prisma, type PrismaClient } from '@prisma/client';
import { buildSearchText } from './search-text';

/**
 * Keeps the denormalised catalog columns (price, discountPercent, ratingAverage, ratingCount)
 * in sync. Takes the client as a parameter so seeds/scripts can use it without the API env.
 * Call after ANY change to product/variant prices or review moderation.
 */

type Db = PrismaClient | Prisma.TransactionClient;

/** A sale price only counts when it is positive and strictly below the regular price. */
export function effectivePrice(regular: Prisma.Decimal, sale: Prisma.Decimal | null): { price: Prisma.Decimal; onSale: boolean } {
  if (sale && sale.gt(0) && sale.lt(regular)) return { price: sale, onSale: true };
  return { price: regular, onSale: false };
}

export function discountPercent(regular: Prisma.Decimal, price: Prisma.Decimal): number {
  if (regular.lte(0) || price.gte(regular)) return 0;
  return Math.floor(regular.minus(price).div(regular).times(100).toNumber());
}

export async function recomputeProductPricing(db: Db, productId: string) {
  const p = await db.product.findUniqueOrThrow({
    where: { id: productId },
    select: {
      regularPrice: true,
      salePrice: true,
      hasVariants: true,
      variants: { where: { isActive: true }, select: { regularPrice: true, salePrice: true } },
    },
  });
  let price: Prisma.Decimal;
  let percent: number;
  if (p.hasVariants && p.variants.length > 0) {
    // "From" price = cheapest active variant; discount = best variant discount.
    const priced = p.variants.map((v) => ({ regular: v.regularPrice, ...effectivePrice(v.regularPrice, v.salePrice) }));
    priced.sort((a, b) => a.price.comparedTo(b.price));
    price = priced[0]!.price;
    percent = Math.max(...priced.map((v) => discountPercent(v.regular, v.price)));
  } else {
    const e = effectivePrice(p.regularPrice, p.salePrice);
    price = e.price;
    percent = discountPercent(p.regularPrice, e.price);
  }
  await db.product.update({ where: { id: productId }, data: { price, discountPercent: percent } });
}

/** Rebuilds products.searchText. Call after title/brand/category/SKU/tag changes. */
export async function recomputeProductSearchText(db: Db, productId: string) {
  const p = await db.product.findUniqueOrThrow({
    where: { id: productId },
    select: {
      title: true, sku: true, tags: true, shortDescription: true,
      brand: { select: { name: true } },
      categories: { select: { category: { select: { name: true } } } },
      variants: { select: { sku: true, name: true } },
    },
  });
  const tags = Array.isArray(p.tags) ? p.tags.filter((t): t is string => typeof t === 'string') : [];
  const searchText = buildSearchText([
    p.title, p.sku, p.brand?.name, ...p.categories.map((c) => c.category.name),
    ...p.variants.flatMap((v) => [v.sku, v.name]), ...tags, p.shortDescription,
  ]);
  await db.product.update({ where: { id: productId }, data: { searchText } });
}

/** Refreshes every denormalised column for one product. */
export async function refreshProductDenormalized(db: Db, productId: string) {
  await recomputeProductPricing(db, productId);
  await recomputeProductSearchText(db, productId);
  await recomputeProductRating(db, productId);
}

export async function recomputeProductRating(db: Db, productId: string) {
  const agg = await db.review.aggregate({
    where: { productId, status: 'APPROVED' },
    _avg: { rating: true },
    _count: { _all: true },
  });
  await db.product.update({
    where: { id: productId },
    data: {
      ratingAverage: new Prisma.Decimal((agg._avg.rating ?? 0).toFixed(2)),
      ratingCount: agg._count._all,
    },
  });
}
