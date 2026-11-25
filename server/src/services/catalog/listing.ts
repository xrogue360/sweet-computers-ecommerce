import { Prisma } from '@prisma/client';
import { CONDITIONS, type FacetsDTO, type ListQuery, type ListResponse, type SortKey } from '@shared/catalog';
import { prisma } from '../../lib/prisma';
import { notFound } from '../../lib/errors';
import { hiddenCategoryIds, resolveCategory } from './categories';
import { cardSelect, toCard } from './serialize';
import { correctTokens, scoreProduct, searchWhere, tokenize } from './search';

/** Base storefront visibility: published, and not exclusively filed under hidden categories. */
export async function visibleWhere(): Promise<Prisma.ProductWhereInput> {
  const hidden = await hiddenCategoryIds();
  if (hidden.size === 0) return { isPublished: true };
  return {
    isPublished: true,
    OR: [{ categories: { none: {} } }, { categories: { some: { categoryId: { notIn: [...hidden] } } } }],
  };
}

const inv = () => prisma.inventory.fields;

/** In stock = untracked/digital, or available (onHand > reserved) on the product or any active variant. */
export function inStockWhere(): Prisma.ProductWhereInput {
  return {
    OR: [
      { type: 'DIGITAL' },
      { hasVariants: false, inventory: { OR: [{ trackInventory: false }, { onHand: { gt: inv().reserved } }] } },
      {
        hasVariants: true,
        variants: { some: { isActive: true, inventory: { OR: [{ trackInventory: false }, { onHand: { gt: inv().reserved } }] } } },
      },
    ],
  };
}

const ORDER: Record<Exclude<SortKey, 'relevance'>, Prisma.ProductOrderByWithRelationInput[]> = {
  newest: [{ createdAt: 'desc' }, { id: 'asc' }],
  price_asc: [{ price: 'asc' }, { id: 'asc' }],
  price_desc: [{ price: 'desc' }, { id: 'asc' }],
  popular: [{ salesCount: 'desc' }, { ratingCount: 'desc' }, { id: 'asc' }],
  rating: [{ ratingAverage: 'desc' }, { ratingCount: 'desc' }, { id: 'asc' }],
  discount: [{ discountPercent: 'desc' }, { price: 'asc' }, { id: 'asc' }],
};

const RELEVANCE_CAP = 1000;

export async function listProducts(query: ListQuery): Promise<ListResponse> {
  const base = await visibleWhere();
  const scope: Prisma.ProductWhereInput[] = [base];

  // Category scope (includes descendants).
  let category: ListResponse['category'] = null;
  if (query.category) {
    const resolved = await resolveCategory(query.category);
    if (!resolved) throw notFound('Category not found.');
    category = {
      name: resolved.category.name,
      slug: resolved.category.slug,
      description: resolved.category.description,
      breadcrumbs: resolved.breadcrumbs,
    };
    scope.push({ categories: { some: { categoryId: { in: resolved.descendantIds } } } });
  }

  // Search scope (with spelling correction when nothing matches).
  let tokens = query.q ? tokenize(query.q) : [];
  let correctedQuery: string | undefined;
  if (tokens.length) {
    const scoped = { AND: scope };
    if ((await prisma.product.count({ where: { AND: [scoped, searchWhere(tokens)] } })) === 0) {
      const fixed = await correctTokens(tokens, scoped);
      if (fixed) {
        tokens = fixed;
        correctedQuery = fixed.join(' ');
      }
    }
    scope.push(searchWhere(tokens));
  }

  // User filters (facets are computed on scope only, so options don't vanish when selected).
  const filters: Prisma.ProductWhereInput[] = [];
  if (query.brand.length) filters.push({ brand: { slug: { in: query.brand } } });
  if (query.minPrice !== undefined) filters.push({ price: { gte: query.minPrice } });
  if (query.maxPrice !== undefined) filters.push({ price: { lte: query.maxPrice } });
  if (query.inStock) filters.push(inStockWhere());
  if (query.minRating) filters.push({ ratingAverage: { gte: query.minRating }, ratingCount: { gt: 0 } });
  if (query.condition.length) filters.push({ condition: { in: query.condition } });
  for (const [key, values] of Object.entries(query.attributes)) {
    filters.push({ attributes: { some: { attribute: { key }, value: { in: values } } } });
  }

  const where: Prisma.ProductWhereInput = { AND: [...scope, ...filters] };
  const sort: SortKey = query.sort ?? (tokens.length ? 'relevance' : 'popular');
  const skip = (query.page - 1) * query.pageSize;

  let total: number;
  let ids: string[];
  if (sort === 'relevance' && tokens.length) {
    const matches = await prisma.product.findMany({
      where,
      take: RELEVANCE_CAP,
      select: { id: true, title: true, sku: true, salesCount: true, brand: { select: { name: true } } },
    });
    total = matches.length;
    ids = matches
      .map((m) => ({ id: m.id, s: scoreProduct(m, tokens, query.q ?? '') }))
      .sort((a, b) => b.s - a.s || a.id.localeCompare(b.id))
      .slice(skip, skip + query.pageSize)
      .map((m) => m.id);
  } else {
    const orderBy = ORDER[sort === 'relevance' ? 'popular' : sort];
    const [count, rows] = await Promise.all([
      prisma.product.count({ where }),
      prisma.product.findMany({ where, orderBy, skip, take: query.pageSize, select: { id: true } }),
    ]);
    total = count;
    ids = rows.map((r) => r.id);
  }

  const rows = await prisma.product.findMany({ where: { id: { in: ids } }, select: cardSelect });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const products = ids.flatMap((id) => (byId.has(id) ? [toCard(byId.get(id)!)] : []));

  return {
    products,
    total,
    page: query.page,
    pageSize: query.pageSize,
    pageCount: Math.max(1, Math.ceil(total / query.pageSize)),
    sort,
    facets: await facetsFor({ AND: scope }),
    correctedQuery,
    category,
  };
}

async function facetsFor(scope: Prisma.ProductWhereInput): Promise<FacetsDTO> {
  const [brandGroups, priceAgg, conditionGroups] = await Promise.all([
    prisma.product.groupBy({ by: ['brandId'], where: { AND: [scope, { brandId: { not: null } }] }, _count: { _all: true } }),
    prisma.product.aggregate({ where: scope, _min: { price: true }, _max: { price: true } }),
    prisma.product.groupBy({ by: ['condition'], where: scope, _count: { _all: true } }),
  ]);

  const brandIds = brandGroups.map((b) => b.brandId!).filter(Boolean);
  const brands = brandIds.length
    ? await prisma.brand.findMany({ where: { id: { in: brandIds }, isVisible: true }, select: { id: true, name: true, slug: true } })
    : [];
  const brandCount = new Map(brandGroups.map((b) => [b.brandId, b._count._all]));

  // Attribute facets: only values present on products in scope, so they are naturally category-relevant.
  const attrWhere: Prisma.AttributeWhereInput = { isFilterable: true };
  const attrs = await prisma.attribute.findMany({ where: attrWhere, orderBy: { sortOrder: 'asc' }, select: { id: true, key: true, name: true } });
  const valueGroups = attrs.length
    ? await prisma.productAttributeValue.groupBy({
        by: ['attributeId', 'value'],
        where: { attributeId: { in: attrs.map((a) => a.id) }, product: scope },
        _count: { _all: true },
      })
    : [];

  const attributes = attrs
    .map((a) => ({
      key: a.key,
      name: a.name,
      values: valueGroups
        .filter((g) => g.attributeId === a.id)
        .map((g) => ({ value: g.value, count: g._count._all }))
        .sort((x, y) => x.value.localeCompare(y.value, undefined, { numeric: true })),
    }))
    .filter((a) => a.values.length > 0);

  return {
    brands: brands
      .map((b) => ({ slug: b.slug, name: b.name, count: brandCount.get(b.id) ?? 0 }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    price:
      priceAgg._min.price && priceAgg._max.price
        ? { min: Math.floor(priceAgg._min.price.toNumber()), max: Math.ceil(priceAgg._max.price.toNumber()) }
        : null,
    conditions: CONDITIONS.flatMap((c) => {
      const n = conditionGroups.find((g) => g.condition === c)?._count._all ?? 0;
      return n ? [{ value: c, count: n }] : [];
    }),
    attributes,
  };
}
