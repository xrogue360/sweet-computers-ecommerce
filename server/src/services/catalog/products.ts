import type { Prisma } from '@prisma/client';
import type { ProductCardDTO, ReviewsResponse, SuggestResponse } from '@shared/catalog';
import { prisma } from '../../lib/prisma';
import { allCategories, hiddenCategoryIds, resolveCategory } from './categories';
import { cardSelect, detailSelect, toCard, toDetail } from './serialize';
import { promotionLabelFor } from '../promotions';
import { visibleWhere } from './listing';
import { correctTokens, scoreProduct, searchWhere, tokenize } from './search';

export async function cardsWhere(where: Prisma.ProductWhereInput, orderBy: Prisma.ProductOrderByWithRelationInput[], take: number) {
  const rows = await prisma.product.findMany({ where: { AND: [await visibleWhere(), where] }, orderBy, take, select: cardSelect });
  return rows.map(toCard);
}

/** Cards for the given ids, in the given order (unpublished/hidden ones silently dropped). */
export async function cardsByIds(ids: string[]): Promise<ProductCardDTO[]> {
  if (!ids.length) return [];
  const rows = await prisma.product.findMany({ where: { AND: [await visibleWhere(), { id: { in: ids } }] }, select: cardSelect });
  const byId = new Map(rows.map((r) => [r.id, toCard(r)]));
  return ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
}

export async function productBySlug(slug: string) {
  const row = await prisma.product.findFirst({ where: { AND: [await visibleWhere(), { slug }] }, select: detailSelect });
  if (!row) return null;
  // Breadcrumbs follow the primary visible category.
  const hidden = await hiddenCategoryIds();
  const primary = row.categories.find((c) => !hidden.has(c.categoryId));
  const resolved = primary ? await resolveCategory(primary.category.slug) : null;
  const detail = toDetail(row, resolved?.breadcrumbs ?? []);
  detail.promotion = await promotionLabelFor(row.id, row.categories.map((c) => c.categoryId));
  return { row, detail };
}

/** Same-category products first, then same-brand, ranked by popularity. */
export async function relatedProducts(productId: string, limit = 8): Promise<ProductCardDTO[]> {
  const p = await prisma.product.findUnique({
    where: { id: productId },
    select: { brandId: true, categories: { select: { categoryId: true } } },
  });
  if (!p) return [];
  const catIds = p.categories.map((c) => c.categoryId);
  const sameCat = catIds.length
    ? await cardsWhere({ id: { not: productId }, categories: { some: { categoryId: { in: catIds } } } }, [{ salesCount: 'desc' }, { createdAt: 'desc' }], limit)
    : [];
  if (sameCat.length >= limit || !p.brandId) return sameCat;
  const more = await cardsWhere(
    { id: { notIn: [productId, ...sameCat.map((c) => c.id)] }, brandId: p.brandId },
    [{ salesCount: 'desc' }],
    limit - sameCat.length,
  );
  return [...sameCat, ...more];
}

/** Recommendations from the categories of recently viewed products; falls back to best sellers. */
export async function recommended(viewedIds: string[], limit = 8): Promise<ProductCardDTO[]> {
  let picks: ProductCardDTO[] = [];
  if (viewedIds.length) {
    const cats = await prisma.productCategory.findMany({ where: { productId: { in: viewedIds } }, select: { categoryId: true } });
    const catIds = [...new Set(cats.map((c) => c.categoryId))];
    if (catIds.length) {
      picks = await cardsWhere(
        { id: { notIn: viewedIds }, categories: { some: { categoryId: { in: catIds } } } },
        [{ ratingAverage: 'desc' }, { salesCount: 'desc' }],
        limit,
      );
    }
  }
  if (picks.length < limit) {
    const fill = await cardsWhere({ id: { notIn: [...viewedIds, ...picks.map((p) => p.id)] } }, [{ isFeatured: 'desc' }, { salesCount: 'desc' }], limit - picks.length);
    picks = [...picks, ...fill];
  }
  return picks;
}

export async function suggest(q: string): Promise<SuggestResponse> {
  let tokens = tokenize(q);
  if (!tokens.length) return { products: [], categories: [], brands: [] };
  const base = await visibleWhere();
  let correctedQuery: string | undefined;
  let matches = await prisma.product.findMany({
    where: { AND: [base, searchWhere(tokens)] },
    take: 50,
    select: { id: true, title: true, sku: true, salesCount: true, brand: { select: { name: true } } },
  });
  if (!matches.length) {
    const fixed = await correctTokens(tokens, base);
    if (fixed) {
      tokens = fixed;
      correctedQuery = fixed.join(' ');
      matches = await prisma.product.findMany({
        where: { AND: [base, searchWhere(tokens)] },
        take: 50,
        select: { id: true, title: true, sku: true, salesCount: true, brand: { select: { name: true } } },
      });
    }
  }
  const topIds = matches
    .map((m) => ({ id: m.id, s: scoreProduct(m, tokens, correctedQuery ?? q) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, 6)
    .map((m) => m.id);
  const cards = await cardsByIds(topIds);

  const hidden = await hiddenCategoryIds();
  const cats = (await allCategories())
    .filter((c) => !hidden.has(c.id) && tokens.some((t) => c.name.toLowerCase().includes(t)))
    .slice(0, 4)
    .map((c) => ({ name: c.name, slug: c.slug }));
  // Rank brands by how many query words they match (then name), so exact matches win.
  const brandRows = await prisma.brand.findMany({
    where: { isVisible: true, OR: tokens.map((t) => ({ name: { contains: t } })) },
    take: 50,
    select: { name: true, slug: true },
  });
  const brandScore = (name: string) => tokens.filter((t) => name.toLowerCase().includes(t)).length;
  const brands = brandRows.sort((a, b) => brandScore(b.name) - brandScore(a.name) || a.name.localeCompare(b.name)).slice(0, 4);
  return {
    products: cards.map((c) => ({ slug: c.slug, title: c.title, price: c.price, image: c.image, brand: c.brand?.name ?? null })),
    categories: cats,
    brands,
    correctedQuery,
  };
}

const REVIEW_PAGE = 10;

export async function productReviews(productId: string, page: number): Promise<ReviewsResponse> {
  const where = { productId, status: 'APPROVED' as const };
  const [rows, groups] = await Promise.all([
    prisma.review.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * REVIEW_PAGE,
      take: REVIEW_PAGE,
      select: {
        id: true, rating: true, title: true, body: true, isVerifiedPurchase: true, createdAt: true,
        user: { select: { firstName: true, lastName: true } },
      },
    }),
    prisma.review.groupBy({ by: ['rating'], where, _count: { _all: true } }),
  ]);
  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } as Record<1 | 2 | 3 | 4 | 5, number>;
  let count = 0;
  let sum = 0;
  for (const g of groups) {
    const r = g.rating as 1 | 2 | 3 | 4 | 5;
    if (r >= 1 && r <= 5) {
      distribution[r] = g._count._all;
      count += g._count._all;
      sum += r * g._count._all;
    }
  }
  return {
    reviews: rows.map((r) => ({
      id: r.id,
      rating: r.rating,
      title: r.title,
      body: r.body,
      // Privacy: first name + last initial only.
      author: `${r.user.firstName} ${r.user.lastName.charAt(0)}.`.trim(),
      isVerifiedPurchase: r.isVerifiedPurchase,
      createdAt: r.createdAt.toISOString(),
    })),
    summary: { average: count ? Math.round((sum / count) * 10) / 10 : 0, count, distribution },
    page,
    pageCount: Math.max(1, Math.ceil(count / REVIEW_PAGE)),
  };
}
