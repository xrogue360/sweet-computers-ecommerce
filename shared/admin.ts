import { z } from 'zod';
import { CONDITIONS } from './catalog';
import { NIGERIAN_STATES } from './cart';
import { emailSchema } from './schemas/auth';
import { ROLE_KEYS } from './permissions';

/** Admin API contracts (validated on the server; reused by admin forms). */

const money = z.coerce.number({ message: 'Enter a number (digits only, no commas or ₦)' }).min(0, 'Must be 0 or more').max(1_000_000_000);
const optMoney = z.union([z.literal('').transform(() => null), z.null(), money]).optional().transform((v) => (v === undefined ? null : v));
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));
const slugField = z
  .string()
  .trim()
  .toLowerCase()
  .max(180)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and hyphens')
  .optional()
  .or(z.literal('').transform(() => undefined));
/** An image uploaded to this site's own disk (see server/src/services/media.ts). */
export const UPLOADED_PATH = /^\/uploads\/[A-Za-z0-9/_.-]+$/;
const isHttpUrl = (u: string) => {
  try {
    return ['https:', 'http:'].includes(new URL(u).protocol);
  } catch {
    return false;
  }
};
/** A full http(s) URL, or an image uploaded to this site (/uploads/…). */
export const urlField = z
  .string()
  .trim()
  .max(500)
  .refine((u) => (UPLOADED_PATH.test(u) && !u.includes('..')) || isHttpUrl(u), 'Enter a full https:// URL or upload an image');

export const imageInputSchema = z.object({
  url: urlField,
  alt: optText(255),
  isScreenshot: z.boolean().default(false),
});

export const specInputSchema = z.object({
  group: z.string().trim().max(60).default('General'),
  label: z.string().trim().min(1).max(100),
  value: z.string().trim().min(1).max(300),
});

export const variantInputSchema = z.object({
  id: z.string().max(40).optional(),
  sku: z.string().trim().toUpperCase().min(2).max(64).regex(/^[A-Z0-9._-]+$/, 'Letters, numbers, dot, dash, underscore'),
  name: z.string().trim().min(1).max(255),
  options: z.record(z.string().trim().min(1).max(40), z.string().trim().min(1).max(100)).refine((o) => Object.keys(o).length > 0, 'Add at least one option'),
  regularPrice: money,
  salePrice: optMoney,
  costPrice: optMoney,
  imageUrl: urlField.optional().nullable().or(z.literal('').transform(() => null)),
  isActive: z.boolean().default(true),
  stock: z.coerce.number().int().min(0).max(1_000_000).optional(),
});

export const productInputSchema = z
  .object({
    sku: z.string().trim().toUpperCase().min(2).max(64).regex(/^[A-Z0-9._-]+$/, 'Letters, numbers, dot, dash, underscore'),
    title: z.string().trim().min(3, 'Enter a product title').max(255),
    slug: slugField,
    brandId: z.string().max(40).nullable().optional(),
    type: z.enum(['PHYSICAL', 'DIGITAL']).default('PHYSICAL'),
    condition: z.enum(CONDITIONS).default('NEW'),
    shortDescription: optText(500),
    description: optText(20000),
    regularPrice: money,
    salePrice: optMoney,
    costPrice: optMoney,
    warranty: optText(255),
    weightKg: optMoney,
    lengthCm: optMoney,
    widthCm: optMoney,
    heightCm: optMoney,
    tags: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
    isFeatured: z.boolean().default(false),
    isPublished: z.boolean().default(false),
    categoryIds: z.array(z.string().max(40)).max(10).default([]),
    images: z.array(imageInputSchema).max(20).default([]),
    specifications: z.array(specInputSchema).max(80).default([]),
    attributes: z.record(z.string().max(64), z.string().trim().max(191)).default({}),
    videoUrl: urlField.optional().nullable().or(z.literal('').transform(() => null)),
    seoTitle: optText(191),
    seoDescription: optText(320),
    softwareVersion: optText(64),
    systemRequirements: optText(5000),
    licenseInfo: optText(5000),
    licenseProvider: optText(64),
    /** Simple products only: stock on hand (changes are recorded as inventory adjustments). */
    stock: z.coerce.number().int().min(0).max(1_000_000).optional(),
    lowStockThreshold: z.coerce.number().int().min(0).max(100_000).optional(),
    trackInventory: z.boolean().optional(),
    variants: z.array(variantInputSchema).max(100).default([]),
  })
  .superRefine((p, ctx) => {
    if (p.salePrice !== null && p.salePrice >= p.regularPrice && p.variants.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['salePrice'], message: 'Sale price must be lower than the regular price' });
    }
    p.variants.forEach((v, i) => {
      if (v.salePrice !== null && v.salePrice >= v.regularPrice) {
        ctx.addIssue({ code: 'custom', path: ['variants', i, 'salePrice'], message: 'Sale price must be lower than the regular price' });
      }
    });
    const skus = p.variants.map((v) => v.sku);
    if (new Set(skus).size !== skus.length || skus.includes(p.sku)) {
      ctx.addIssue({ code: 'custom', path: ['variants'], message: 'Every variant needs a unique SKU (different from the product SKU)' });
    }
  });
export type ProductInput = z.input<typeof productInputSchema>;
export type ProductParsed = z.output<typeof productInputSchema>;

export const categoryInputSchema = z.object({
  name: z.string().trim().min(2).max(150),
  slug: slugField,
  parentId: z.string().max(40).nullable().optional(),
  description: optText(5000),
  imageUrl: urlField.optional().nullable().or(z.literal('').transform(() => null)),
  isVisible: z.boolean().default(true),
  sortOrder: z.coerce.number().int().min(0).max(10_000).optional(),
  seoTitle: optText(191),
  seoDescription: optText(320),
});

export const reorderSchema = z.object({
  items: z.array(z.object({ id: z.string().max(40), sortOrder: z.number().int().min(0).max(10_000) })).min(1).max(500),
});

export const brandInputSchema = z.object({
  name: z.string().trim().min(1).max(150),
  slug: slugField,
  logoUrl: urlField.optional().nullable().or(z.literal('').transform(() => null)),
  isVisible: z.boolean().default(true),
});

export const inventoryAdjustSchema = z.object({
  mode: z.enum(['set', 'delta']),
  quantity: z.coerce.number().int().min(-1_000_000).max(1_000_000),
  reason: z.string().trim().min(3, 'Give a reason (e.g. stock count, damaged, new delivery)').max(255),
  lowStockThreshold: z.coerce.number().int().min(0).max(100_000).optional(),
  /** Optimistic concurrency: the version the admin saw. */
  expectedVersion: z.coerce.number().int().min(0).optional(),
});

export const customerUpdateSchema = z
  .object({ isActive: z.boolean().optional(), emailVerified: z.literal(true).optional() })
  .refine((v) => v.isActive !== undefined || v.emailVerified, 'Nothing to update');

export const staffCreateSchema = z.object({
  email: emailSchema,
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  roleKey: z.enum(ROLE_KEYS as [string, ...string[]]),
});
export const staffUpdateSchema = z.object({
  roleKey: z.enum(ROLE_KEYS as [string, ...string[]]).nullable().optional(),
  isActive: z.boolean().optional(),
});

const rateSchema = z.object({
  state: z.enum(NIGERIAN_STATES),
  city: optText(100),
  fee: money,
  estimatedDaysMin: z.coerce.number().int().min(0).max(60).nullable().optional(),
  estimatedDaysMax: z.coerce.number().int().min(0).max(60).nullable().optional(),
  isActive: z.boolean().default(true),
});

export const deliveryZoneSchema = z
  .object({
    name: z.string().trim().min(2).max(150),
    states: z.array(z.enum(NIGERIAN_STATES)).max(37).default([]),
    baseFee: money,
    freeShippingThreshold: optMoney,
    estimatedDaysMin: z.coerce.number().int().min(0).max(60).nullable().optional(),
    estimatedDaysMax: z.coerce.number().int().min(0).max(60).nullable().optional(),
    isActive: z.boolean().default(true),
    sortOrder: z.coerce.number().int().min(0).max(10_000).default(0),
    rates: z.array(rateSchema).max(500).default([]),
  })
  .superRefine((z0, ctx) => {
    if (!z0.states.length && !z0.rates.length) ctx.addIssue({ code: 'custom', path: ['states'], message: 'Add at least one state or rate' });
    if (z0.estimatedDaysMin != null && z0.estimatedDaysMax != null && z0.estimatedDaysMin > z0.estimatedDaysMax) {
      ctx.addIssue({ code: 'custom', path: ['estimatedDaysMax'], message: 'Max days must be ≥ min days' });
    }
  });

export const pickupSchema = z.object({
  name: z.string().trim().min(2).max(150),
  address: z.string().trim().min(5).max(500),
  city: z.string().trim().min(2).max(100),
  state: z.enum(NIGERIAN_STATES),
  phone: optText(32),
  openingHours: optText(255),
  isActive: z.boolean().default(true),
});

/** Per-key validators for store settings (values only; secrets never live in settings). */
const optUrl = z.union([z.literal(''), urlField]);
const plain = (max: number) => z.string().trim().max(max);
export const SETTINGS_SCHEMAS = {
  'store.name': plain(150).min(2),
  'store.tagline': plain(300),
  'store.logoUrl': optUrl,
  'store.faviconUrl': optUrl,
  'store.announcement': z.object({ enabled: z.boolean(), text: plain(200), link: z.union([z.literal(''), z.string().trim().max(300).regex(/^(\/|https?:\/\/)/, 'Use a /path or full URL')]) }),
  'contact.email': z.union([z.literal(''), emailSchema]),
  'contact.phone': plain(40),
  'contact.whatsapp': plain(40).regex(/^[+\d\s()-]*$/, 'Digits, spaces and + only'),
  'contact.address': plain(500),
  'contact.businessHours': plain(200),
  'social.links': z.object({ facebook: optUrl, instagram: optUrl, x: optUrl, linkedin: optUrl, youtube: optUrl, tiktok: optUrl }),
  'developer.credit': plain(100),
  'bank.transfer': z.object({
    enabled: z.boolean(),
    bankName: plain(100),
    accountName: plain(150),
    accountNumber: plain(20).regex(/^\d*$/, 'Digits only'),
    instructions: plain(1000),
  }),
  'seo.defaults': z.object({ title: plain(191), description: plain(320), ogImageUrl: optUrl }),
  'store.maintenance': z.object({ enabled: z.boolean(), message: plain(500) }),
} as const;
export type SettingsKey = keyof typeof SETTINGS_SCHEMAS;

export interface DashboardDTO {
  range: { from: string; to: string };
  totals: {
    revenue: string;
    orders: number;
    pendingOrders: number;
    awaitingPaymentVerification: number;
    customers: number;
    newCustomers: number;
    products: number;
    publishedProducts: number;
    lowStock: number;
    outOfStock: number;
  };
  salesByDay: { date: string; revenue: string; orders: number }[];
  topSellers: { productId: string | null; title: string; quantity: number; revenue: string }[];
  categoryRevenue: { category: string; revenue: string }[];
  paymentsByMethod: { method: string; count: number; amount: string }[];
  /** Orders placed in the range, by current status (every order, paid or not). */
  ordersByStatus: { status: string; count: number }[];
  lowStockItems: { inventoryId: string; sku: string; title: string; available: number; threshold: number }[];
}
