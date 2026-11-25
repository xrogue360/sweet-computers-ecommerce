import { Prisma } from '@prisma/client';
import type {
  ProductCardDTO,
  ProductDetailDTO,
  SpecDTO,
  StockStatus,
  VariantDTO,
} from '@shared/catalog';
import { effectivePrice } from './denormalize';

/**
 * Explicit `select` shapes for storefront queries. costPrice is deliberately never selected,
 * so it cannot leak into a storefront response.
 */
const inventorySelect = { onHand: true, reserved: true, lowStockThreshold: true, trackInventory: true } as const;

export const cardSelect = {
  id: true,
  slug: true,
  title: true,
  sku: true,
  type: true,
  condition: true,
  regularPrice: true,
  salePrice: true,
  price: true,
  discountPercent: true,
  hasVariants: true,
  isFeatured: true,
  ratingAverage: true,
  ratingCount: true,
  brand: { select: { name: true, slug: true } },
  images: { where: { isScreenshot: false }, orderBy: { sortOrder: 'asc' }, take: 1, select: { url: true, alt: true } },
  inventory: { select: inventorySelect },
  variants: {
    where: { isActive: true },
    select: { regularPrice: true, salePrice: true, inventory: { select: inventorySelect } },
  },
  categories: {
    orderBy: { isPrimary: 'desc' },
    take: 1,
    select: { category: { select: { name: true, slug: true } } },
  },
} satisfies Prisma.ProductSelect;

export type CardRow = Prisma.ProductGetPayload<{ select: typeof cardSelect }>;

type Inv = { onHand: number; reserved: number; lowStockThreshold: number; trackInventory: boolean } | null;

export function stockOf(inv: Inv, type: 'PHYSICAL' | 'DIGITAL'): { status: StockStatus; available: number | null } {
  if (type === 'DIGITAL' || (inv && !inv.trackInventory)) return { status: 'in_stock', available: null };
  if (!inv) return { status: 'out_of_stock', available: 0 };
  const available = Math.max(0, inv.onHand - inv.reserved);
  if (available === 0) return { status: 'out_of_stock', available: 0 };
  // Exact counts are only revealed when low ("Only 2 left").
  if (available <= inv.lowStockThreshold) return { status: 'low_stock', available };
  return { status: 'in_stock', available: null };
}

function aggregateVariantStock(variants: { inventory: Inv }[], type: 'PHYSICAL' | 'DIGITAL') {
  const states = variants.map((v) => stockOf(v.inventory, type));
  if (states.some((s) => s.status === 'in_stock')) return { status: 'in_stock' as const, available: null };
  const low = states.filter((s) => s.status === 'low_stock');
  if (low.length) return { status: 'low_stock' as const, available: low.reduce((n, s) => n + (s.available ?? 0), 0) };
  return { status: 'out_of_stock' as const, available: 0 };
}

const money = (d: Prisma.Decimal) => d.toFixed(2);

export function toCard(p: CardRow): ProductCardDTO {
  let compareAt: string | null = null;
  if (p.hasVariants && p.variants.length) {
    // Show a strike-through only when the cheapest variant itself is on sale.
    const cheapest = p.variants
      .map((v) => ({ regular: v.regularPrice, ...effectivePrice(v.regularPrice, v.salePrice) }))
      .sort((a, b) => a.price.comparedTo(b.price))[0]!;
    if (cheapest.onSale) compareAt = money(cheapest.regular);
  } else {
    const e = effectivePrice(p.regularPrice, p.salePrice);
    if (e.onSale) compareAt = money(p.regularPrice);
  }
  const stock = p.hasVariants && p.variants.length ? aggregateVariantStock(p.variants, p.type) : stockOf(p.inventory, p.type);
  const cat = p.categories[0]?.category ?? null;
  return {
    id: p.id,
    slug: p.slug,
    title: p.title,
    sku: p.sku,
    brand: p.brand,
    type: p.type,
    condition: p.condition,
    image: p.images[0] ?? null,
    price: money(p.price),
    compareAtPrice: compareAt,
    discountPercent: compareAt ? p.discountPercent : 0,
    hasVariants: p.hasVariants,
    stock,
    rating: { average: Number(p.ratingAverage), count: p.ratingCount },
    isFeatured: p.isFeatured,
    primaryCategory: cat,
  };
}

export const detailSelect = {
  ...cardSelect,
  shortDescription: true,
  description: true,
  specifications: true,
  videoUrl: true,
  warranty: true,
  weightKg: true,
  lengthCm: true,
  widthCm: true,
  heightCm: true,
  tags: true,
  seoTitle: true,
  seoDescription: true,
  softwareVersion: true,
  systemRequirements: true,
  licenseInfo: true,
  updatedAt: true,
  images: { orderBy: { sortOrder: 'asc' }, select: { url: true, alt: true, isScreenshot: true } },
  variants: {
    where: { isActive: true },
    orderBy: [{ sortOrder: 'asc' }, { regularPrice: 'asc' }],
    select: {
      id: true, sku: true, name: true, options: true, regularPrice: true, salePrice: true, imageUrl: true,
      inventory: { select: inventorySelect },
    },
  },
  categories: {
    orderBy: { isPrimary: 'desc' },
    select: { categoryId: true, category: { select: { name: true, slug: true, isVisible: true } } },
  },
  attributes: { select: { value: true, attribute: { select: { key: true, name: true, sortOrder: true } } } },
} satisfies Prisma.ProductSelect;

export type DetailRow = Prisma.ProductGetPayload<{ select: typeof detailSelect }>;

function parseSpecs(json: Prisma.JsonValue | null): SpecDTO[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((s) => {
    if (!s || typeof s !== 'object' || Array.isArray(s)) return [];
    const { group, label, value } = s as Record<string, unknown>;
    if (typeof label !== 'string' || (typeof value !== 'string' && typeof value !== 'number')) return [];
    return [{ group: typeof group === 'string' && group ? group : 'General', label, value: String(value) }];
  });
}

function stringRecord(json: Prisma.JsonValue): Record<string, string> {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return {};
  return Object.fromEntries(Object.entries(json).filter(([, v]) => typeof v === 'string' || typeof v === 'number').map(([k, v]) => [k, String(v)]));
}

export function toDetail(p: DetailRow, breadcrumbs: { name: string; slug: string }[]): ProductDetailDTO {
  const card = toCard({
    ...p,
    images: p.images.filter((i) => !i.isScreenshot).slice(0, 1),
    categories: p.categories.slice(0, 1),
  } as unknown as CardRow);
  const variants: VariantDTO[] = p.variants.map((v) => {
    const e = effectivePrice(v.regularPrice, v.salePrice);
    return {
      id: v.id,
      sku: v.sku,
      name: v.name,
      options: stringRecord(v.options),
      price: money(e.price),
      compareAtPrice: e.onSale ? money(v.regularPrice) : null,
      imageUrl: v.imageUrl,
      stock: stockOf(v.inventory, p.type),
    };
  });
  const optionKeys = [...new Set(variants.flatMap((v) => Object.keys(v.options)))];
  const tags = Array.isArray(p.tags) ? p.tags.filter((t): t is string => typeof t === 'string') : [];
  return {
    ...card,
    shortDescription: p.shortDescription,
    description: p.description,
    images: p.images.filter((i) => !i.isScreenshot).map(({ url, alt }) => ({ url, alt })),
    screenshots: p.images.filter((i) => i.isScreenshot).map(({ url, alt }) => ({ url, alt })),
    videoUrl: p.videoUrl,
    specifications: parseSpecs(p.specifications),
    attributes: p.attributes
      .sort((a, b) => a.attribute.sortOrder - b.attribute.sortOrder)
      .map((a) => ({ key: a.attribute.key, name: a.attribute.name, value: a.value })),
    variants,
    optionKeys,
    warranty: p.warranty,
    weightKg: p.weightKg ? p.weightKg.toString() : null,
    dimensionsCm:
      p.lengthCm && p.widthCm && p.heightCm
        ? { length: p.lengthCm.toString(), width: p.widthCm.toString(), height: p.heightCm.toString() }
        : null,
    tags,
    categories: p.categories.filter((c) => c.category.isVisible).map((c) => ({ name: c.category.name, slug: c.category.slug })),
    breadcrumbs,
    digital:
      p.type === 'DIGITAL'
        ? { version: p.softwareVersion, requirements: p.systemRequirements, licenseInfo: p.licenseInfo }
        : null,
    seo: {
      title: p.seoTitle || p.title,
      description: p.seoDescription || p.shortDescription || `${p.title}${p.brand ? ` by ${p.brand.name}` : ''}.`,
    },
    updatedAt: p.updatedAt.toISOString(),
    promotion: null,
  };
}
