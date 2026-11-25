import { urlField } from './admin';
import { z } from 'zod';
import { emailSchema, phoneSchema } from './schemas/auth';

/** Phase 6 contracts: promotions, banners, reviews, support, content. */

const money = z.coerce.number({ message: 'Enter a number' }).min(0).max(1_000_000_000);
const optMoney = z.union([z.literal('').transform(() => null), z.null(), money]).optional().transform((v) => (v === undefined ? null : v));
const optInt = z.union([z.literal('').transform(() => null), z.null(), z.coerce.number().int().min(0).max(10_000_000)]).optional().transform((v) => (v === undefined ? null : v));
const optDate = z.union([z.literal('').transform(() => null), z.null(), z.coerce.date()]).optional().transform((v) => (v === undefined ? null : v));
const optText = (max: number) => z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null));
const linkField = z.union([z.literal('').transform(() => null), z.null(), z.string().trim().max(500).regex(/^(\/|https?:\/\/)/, 'Use a /path or https:// link')]).optional().transform((v) => v ?? null);
const imageField = z.union([z.literal('').transform(() => null), z.null(), urlField]).optional().transform((v) => v ?? null);

const dateWindow = <T extends { startsAt?: Date | null; endsAt?: Date | null; expiresAt?: Date | null }>(v: T, ctx: z.RefinementCtx) => {
  const end = v.endsAt ?? v.expiresAt;
  if (v.startsAt && end && v.startsAt >= end) ctx.addIssue({ code: 'custom', path: [v.endsAt !== undefined ? 'endsAt' : 'expiresAt'], message: 'Must be after the start date' });
};
const percentCap = <T extends { discountType: string; value: number }>(v: T, ctx: z.RefinementCtx) => {
  if (v.discountType === 'PERCENTAGE' && (v.value <= 0 || v.value > 100)) ctx.addIssue({ code: 'custom', path: ['value'], message: 'Percentage must be between 1 and 100' });
  if (v.discountType === 'FIXED' && v.value <= 0) ctx.addIssue({ code: 'custom', path: ['value'], message: 'Amount must be more than 0' });
};

export const couponInputSchema = z
  .object({
    code: z.string().trim().toUpperCase().min(3).max(64).regex(/^[A-Z0-9_-]+$/, 'Letters, numbers, - and _ only'),
    description: optText(255),
    discountType: z.enum(['PERCENTAGE', 'FIXED', 'FREE_SHIPPING']),
    value: money.default(0),
    maxDiscount: optMoney,
    minSpend: optMoney,
    usageLimit: optInt,
    perCustomerLimit: optInt,
    startsAt: optDate,
    expiresAt: optDate,
    isActive: z.boolean().default(true),
    stackable: z.boolean().default(false),
  })
  .superRefine(dateWindow)
  .superRefine(percentCap);

export const promotionInputSchema = z
  .object({
    name: z.string().trim().min(2).max(150),
    discountType: z.enum(['PERCENTAGE', 'FIXED', 'FREE_SHIPPING']),
    value: money.default(0),
    startsAt: optDate,
    endsAt: optDate,
    isActive: z.boolean().default(true),
    priority: z.coerce.number().int().min(0).max(1000).default(0),
    productIds: z.array(z.string().max(40)).max(500).default([]),
    categoryIds: z.array(z.string().max(40)).max(100).default([]),
  })
  .superRefine(dateWindow)
  .superRefine(percentCap)
  .superRefine((v, ctx) => {
    if (!v.productIds.length && !v.categoryIds.length) ctx.addIssue({ code: 'custom', path: ['productIds'], message: 'Choose at least one product or category' });
  });

export const bannerInputSchema = z
  .object({
    placement: z.enum(['HERO', 'HOME_PROMO', 'CATEGORY']),
    title: z.string().trim().min(2).max(191),
    subtitle: optText(500),
    imageUrl: imageField,
    mobileImageUrl: imageField,
    ctaLabel: optText(64),
    ctaUrl: linkField,
    secondaryCtaLabel: optText(64),
    secondaryCtaUrl: linkField,
    sortOrder: z.coerce.number().int().min(0).max(10_000).default(0),
    isActive: z.boolean().default(true),
    startsAt: optDate,
    endsAt: optDate,
  })
  .superRefine(dateWindow)
  .superRefine((v, ctx) => {
    if (Boolean(v.ctaLabel) !== Boolean(v.ctaUrl)) ctx.addIssue({ code: 'custom', path: ['ctaUrl'], message: 'Button label and link go together' });
  });

export const homeSectionUpdateSchema = z.object({
  title: z.string().trim().min(2).max(150),
  isVisible: z.boolean(),
  sortOrder: z.coerce.number().int().min(0).max(10_000),
  config: z
    .object({
      productIds: z.array(z.string().max(40)).max(24).optional(),
      categorySlugs: z.array(z.string().max(191)).max(10).optional(),
      limit: z.coerce.number().int().min(1).max(24).optional(),
      items: z.array(z.object({ title: z.string().trim().min(1).max(80), text: z.string().trim().min(1).max(300), icon: z.string().max(20).optional() })).max(6).optional(),
    })
    .default({}),
});

export const reviewInputSchema = z.object({
  rating: z.coerce.number().int().min(1, 'Choose a rating').max(5),
  title: optText(150),
  body: z.string().trim().min(10, 'Tell others a bit more (at least 10 characters)').max(3000),
});
export const reviewReportSchema = z.object({ reason: z.string().trim().min(5, 'Tell us what’s wrong').max(500) });
export const reviewModerationSchema = z.object({ status: z.enum(['APPROVED', 'REJECTED', 'PENDING']) });

export const ticketCreateSchema = z.object({
  name: z.string().trim().min(2).max(200),
  email: emailSchema,
  phone: z.union([z.literal('').transform(() => undefined), phoneSchema]).optional(),
  subject: z.string().trim().min(3, 'Add a short subject').max(255),
  orderNumber: z.string().trim().max(32).optional().or(z.literal('').transform(() => undefined)),
  message: z.string().trim().min(10, 'Please describe the issue (at least 10 characters)').max(5000),
  /** Honeypot: must stay empty (bots fill every field). */
  website: z.string().max(500).optional(),
});
export type TicketCreateInput = z.input<typeof ticketCreateSchema>;
export const ticketReplySchema = z.object({ body: z.string().trim().min(2).max(5000) });
export const ticketAdminUpdateSchema = z.object({
  status: z.enum(['OPEN', 'PENDING_CUSTOMER', 'RESOLVED', 'CLOSED']).optional(),
  priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).optional(),
  assignedToId: z.string().max(40).nullable().optional(),
});

export const faqInputSchema = z.object({
  question: z.string().trim().min(5).max(500),
  answer: z.string().trim().min(2).max(10_000),
  category: optText(100),
  sortOrder: z.coerce.number().int().min(0).max(10_000).default(0),
  isVisible: z.boolean().default(true),
});

export const cmsPageInputSchema = z.object({
  slug: z.string().trim().toLowerCase().min(2).max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Lowercase letters, numbers and hyphens'),
  title: z.string().trim().min(2).max(191),
  body: z.string().trim().min(1).max(200_000),
  isPublished: z.boolean().default(false),
  seoTitle: optText(191),
  seoDescription: optText(320),
});

export const stockAlertSchema = z.object({
  email: emailSchema,
  productId: z.string().max(40),
  variantId: z.string().max(40).nullish(),
});

/** Suggested policy page slugs (admins write the content — none is pre-written). */
export const POLICY_SLUGS = [
  { slug: 'privacy-policy', title: 'Privacy policy' },
  { slug: 'terms-and-conditions', title: 'Terms and conditions' },
  { slug: 'returns-and-refunds', title: 'Returns and refunds' },
  { slug: 'shipping-and-delivery', title: 'Shipping and delivery' },
  { slug: 'warranty', title: 'Warranty' },
] as const;
