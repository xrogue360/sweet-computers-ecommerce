import { z } from 'zod';

/** Catalog API contracts shared by the Express API and the React storefront. */

export const SORTS = ['relevance', 'newest', 'price_asc', 'price_desc', 'popular', 'rating', 'discount'] as const;
export type SortKey = (typeof SORTS)[number];
export const SORT_LABELS: Record<SortKey, string> = {
  relevance: 'Best match',
  newest: 'Newest',
  price_asc: 'Price: low to high',
  price_desc: 'Price: high to low',
  popular: 'Most popular',
  rating: 'Top rated',
  discount: 'Biggest discount',
};

export const CONDITIONS = ['NEW', 'OPEN_BOX', 'REFURBISHED', 'USED'] as const;
export const CONDITION_LABELS: Record<(typeof CONDITIONS)[number], string> = {
  NEW: 'New',
  OPEN_BOX: 'Open box',
  REFURBISHED: 'Refurbished',
  USED: 'Used',
};

/** Filterable attribute keys exposed in URLs as `attr.<key>=v1,v2`. */
export const ATTRIBUTE_PARAM_PREFIX = 'attr.';
export const PAGE_SIZES = [12, 24, 48] as const;

const csv = z
  .string()
  .max(500)
  .optional()
  .transform((v) => (v ? [...new Set(v.split(',').map((s) => s.trim()).filter(Boolean))].slice(0, 20) : []));

const money = z.coerce.number().min(0).max(1_000_000_000).optional();

/** Listing query — identical parsing on server and in the browser URL. */
export const listQuerySchema = z.object({
  q: z.string().trim().max(100).optional().transform((v) => v || undefined),
  category: z.string().max(191).optional(),
  brand: csv,
  minPrice: money,
  maxPrice: money,
  inStock: z
    .enum(['1', 'true', '0', 'false'])
    .optional()
    .transform((v) => v === '1' || v === 'true'),
  minRating: z.coerce.number().int().min(1).max(5).optional(),
  condition: csv.pipe(z.array(z.enum(CONDITIONS))),
  sort: z.enum(SORTS).optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .refine((n) => (PAGE_SIZES as readonly number[]).includes(n))
    .default(24),
});
export type ListQuery = z.output<typeof listQuerySchema> & { attributes: Record<string, string[]> };

/** Splits `attr.ram=16GB,32GB` style params out of a flat record. */
export function parseAttributeParams(params: Record<string, unknown>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(params)) {
    if (!k.startsWith(ATTRIBUTE_PARAM_PREFIX) || typeof v !== 'string') continue;
    const key = k.slice(ATTRIBUTE_PARAM_PREFIX.length);
    if (!/^[a-z0-9_]{1,64}$/.test(key)) continue;
    const values = [...new Set(v.split(',').map((s) => s.trim()).filter(Boolean))].slice(0, 20);
    if (values.length) out[key] = values;
  }
  return out;
}

export function parseListQuery(params: Record<string, unknown>): ListQuery {
  const base = listQuerySchema.parse(params);
  return { ...base, attributes: parseAttributeParams(params) };
}

export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock';

export interface ProductImageDTO {
  url: string;
  alt: string | null;
}

export interface ProductCardDTO {
  id: string;
  slug: string;
  title: string;
  sku: string;
  brand: { name: string; slug: string } | null;
  type: 'PHYSICAL' | 'DIGITAL';
  condition: (typeof CONDITIONS)[number];
  image: ProductImageDTO | null;
  /** Current selling price ("from" price when hasVariants). Decimal as string. */
  price: string;
  /** Regular price, only when a valid sale applies. */
  compareAtPrice: string | null;
  discountPercent: number;
  hasVariants: boolean;
  stock: { status: StockStatus; available: number | null };
  rating: { average: number; count: number };
  isFeatured: boolean;
  primaryCategory: { name: string; slug: string } | null;
}

export interface VariantDTO {
  id: string;
  sku: string;
  name: string;
  options: Record<string, string>;
  price: string;
  compareAtPrice: string | null;
  imageUrl: string | null;
  stock: { status: StockStatus; available: number | null };
}

export interface SpecDTO {
  group: string;
  label: string;
  value: string;
}

export interface ProductDetailDTO extends ProductCardDTO {
  shortDescription: string | null;
  description: string | null;
  images: ProductImageDTO[];
  screenshots: ProductImageDTO[];
  videoUrl: string | null;
  specifications: SpecDTO[];
  attributes: { key: string; name: string; value: string }[];
  variants: VariantDTO[];
  /** Option names in display order, e.g. ["ram", "storage", "color"]. */
  optionKeys: string[];
  warranty: string | null;
  weightKg: string | null;
  dimensionsCm: { length: string; width: string; height: string } | null;
  tags: string[];
  categories: { name: string; slug: string }[];
  breadcrumbs: { name: string; slug: string }[];
  digital: { version: string | null; requirements: string | null; licenseInfo: string | null } | null;
  seo: { title: string; description: string };
  updatedAt: string;
  /** Active automatic promotion for this product (applied in the cart), if any. */
  promotion: { name: string; label: string } | null;
}

export interface FacetsDTO {
  brands: { slug: string; name: string; count: number }[];
  price: { min: number; max: number } | null;
  conditions: { value: (typeof CONDITIONS)[number]; count: number }[];
  attributes: { key: string; name: string; values: { value: string; count: number }[] }[];
}

export interface ListResponse {
  products: ProductCardDTO[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
  sort: SortKey;
  facets: FacetsDTO;
  /** Present when the search had no exact matches and a spelling correction was used. */
  correctedQuery?: string;
  category?: { name: string; slug: string; description: string | null; breadcrumbs: { name: string; slug: string }[] } | null;
}

export interface SuggestResponse {
  products: { slug: string; title: string; price: string; image: ProductImageDTO | null; brand: string | null }[];
  categories: { name: string; slug: string }[];
  brands: { name: string; slug: string }[];
  correctedQuery?: string;
}

export interface ReviewDTO {
  id: string;
  rating: number;
  title: string | null;
  body: string | null;
  author: string;
  isVerifiedPurchase: boolean;
  createdAt: string;
}

export interface ReviewsResponse {
  reviews: ReviewDTO[];
  summary: { average: number; count: number; distribution: Record<1 | 2 | 3 | 4 | 5, number> };
  page: number;
  pageCount: number;
}

export type HomeSectionDTO =
  | { key: string; title: string; kind: 'products'; products: ProductCardDTO[]; viewAllHref: string | null }
  | { key: string; title: string; kind: 'categories' }
  | { key: string; title: string; kind: 'recently_viewed' | 'recommended' | 'newsletter' }
  | { key: string; title: string; kind: 'why_us'; items: { title: string; text: string; icon?: string }[] }
  | { key: string; title: string; kind: 'reviews'; reviews: (ReviewDTO & { product: { title: string; slug: string } })[] }
  | { key: string; title: string; kind: 'brands'; brands: { name: string; slug: string; logoUrl: string }[] };

export interface BannerDTO {
  id: string;
  title: string;
  subtitle: string | null;
  imageUrl: string | null;
  mobileImageUrl: string | null;
  ctaLabel: string | null;
  ctaUrl: string | null;
  secondaryCtaLabel: string | null;
  secondaryCtaUrl: string | null;
}

export interface HomeResponse {
  hero: BannerDTO[];
  promos: BannerDTO[];
  sections: HomeSectionDTO[];
}

export const newsletterSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address').max(191),
  source: z.string().max(64).optional(),
});

/** Inserts Cloudinary delivery transformations for responsive, auto-format images. Other URLs pass through. */
export function optimizedImage(url: string, width: number): string {
  const m = url.match(/^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.*)$/);
  if (!m) return url;
  return `${m[1]}f_auto,q_auto,c_limit,w_${Math.round(width)}/${m[2]}`;
}
