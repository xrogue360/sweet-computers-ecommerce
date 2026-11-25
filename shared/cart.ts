import { z } from 'zod';
import type { ProductImageDTO, StockStatus } from './catalog';
import { emailSchema, phoneSchema } from './schemas/auth';

/** Nigeria's 36 states + FCT, used for addresses and delivery zones. */
export const NIGERIAN_STATES = [
  'Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue', 'Borno', 'Cross River', 'Delta',
  'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'FCT', 'Gombe', 'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi',
  'Kogi', 'Kwara', 'Lagos', 'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers', 'Sokoto',
  'Taraba', 'Yobe', 'Zamfara',
] as const;
export type NigerianState = (typeof NIGERIAN_STATES)[number];

export const MAX_LINE_QTY = 20;
export const MAX_DIGITAL_QTY = 5;

/** Optional free text: blank or whitespace-only input becomes undefined (stored as NULL). */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

// ── Requests ──
export const addItemSchema = z.object({
  productId: z.string().min(10).max(40),
  variantId: z.string().min(10).max(40).nullish(),
  quantity: z.coerce.number().int().min(1).max(MAX_LINE_QTY).default(1),
});
export type AddItemInput = z.input<typeof addItemSchema>;

export const updateItemSchema = z.object({
  quantity: z.coerce.number().int().min(1).max(MAX_LINE_QTY).optional(),
  savedForLater: z.boolean().optional(),
});

export const couponSchema = z.object({ code: z.string().trim().toUpperCase().min(2, 'Enter a coupon code').max(64) });

export const addressSchema = z.object({
  label: optionalText(50),
  fullName: z.string().trim().min(2, 'Enter the recipient’s full name').max(150),
  phone: phoneSchema,
  line1: z.string().trim().min(5, 'Enter the street address').max(255),
  line2: optionalText(255),
  city: z.string().trim().min(2, 'Enter the city or town').max(100),
  state: z.enum(NIGERIAN_STATES, { message: 'Choose a state' }),
  landmark: optionalText(255),
  isDefault: z.boolean().optional(),
});
export type AddressInput = z.input<typeof addressSchema>;

export const contactSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter your full name').max(200),
  email: emailSchema,
  phone: phoneSchema,
});
export type ContactInput = z.input<typeof contactSchema>;

export const DELIVERY_METHODS = ['DELIVERY', 'PICKUP', 'DIGITAL'] as const;

export const checkoutQuoteSchema = z
  .object({
    contact: contactSchema,
    deliveryMethod: z.enum(DELIVERY_METHODS),
    address: addressSchema.omit({ label: true, isDefault: true }).optional(),
    pickupLocationId: z.string().max(40).optional(),
    deliveryInstructions: optionalText(500),
  })
  .superRefine((v, ctx) => {
    if (v.deliveryMethod === 'DELIVERY' && !v.address) ctx.addIssue({ code: 'custom', path: ['address'], message: 'Enter a delivery address' });
    if (v.deliveryMethod === 'PICKUP' && !v.pickupLocationId) ctx.addIssue({ code: 'custom', path: ['pickupLocationId'], message: 'Choose a pickup location' });
  });
export type CheckoutQuoteInput = z.input<typeof checkoutQuoteSchema>;

export const shippingEstimateSchema = z.object({
  state: z.enum(NIGERIAN_STATES),
  city: z.string().trim().max(100).optional(),
});

// ── Responses ──
export interface CartLineDTO {
  id: string;
  productId: string;
  variantId: string | null;
  slug: string;
  title: string;
  variantName: string | null;
  sku: string;
  image: ProductImageDTO | null;
  categorySlug: string | null;
  type: 'PHYSICAL' | 'DIGITAL';
  unitPrice: string;
  compareAtPrice: string | null;
  quantity: number;
  lineTotal: string;
  maxQuantity: number;
  stock: { status: StockStatus; available: number | null };
  savedForLater: boolean;
  /** Problems the customer must resolve before checkout. */
  issue: 'unavailable' | 'out_of_stock' | 'insufficient_stock' | null;
  /** Automatic promotion applied to this line, if any. */
  promotion: { name: string; discount: string } | null;
}

export interface CouponDTO {
  code: string;
  description: string | null;
  discountType: 'PERCENTAGE' | 'FIXED' | 'FREE_SHIPPING';
}

export interface TotalsDTO {
  subtotal: string;
  discount: string;
  shipping: string | null; // null = not yet calculated
  tax: string;
  total: string;
  freeShipping: boolean;
}

export interface CartDTO {
  id: string | null;
  lines: CartLineDTO[];
  saved: CartLineDTO[];
  itemCount: number;
  coupon: CouponDTO | null;
  /** Why an applied coupon no longer applies (e.g. minimum spend no longer met). */
  couponIssue: string | null;
  /** Automatic promotions applied (name and total discount). */
  promotions: { name: string; amount: string }[];
  couponDiscount: string;
  totals: TotalsDTO;
  hasPhysical: boolean;
  canCheckout: boolean;
  /** Notices about changes since the customer last looked (price changes, quantity reduced). */
  notices: string[];
}

export interface ShippingOptionDTO {
  method: 'DELIVERY' | 'PICKUP' | 'DIGITAL';
  id: string; // zone id, pickup id or "digital"
  label: string;
  fee: string;
  freeApplied: boolean;
  etaDays: { min: number; max: number } | null;
  details?: string | null;
}

export interface CheckoutOptionsDTO {
  pickupLocations: { id: string; name: string; address: string; city: string; state: string; phone: string | null; openingHours: string | null }[];
  deliveryStates: string[];
  payment: { paystack: 'live' | 'test' | 'unconfigured'; bankTransfer: boolean };
}

export interface QuoteDTO {
  cart: CartDTO;
  shipping: ShippingOptionDTO;
  totals: TotalsDTO;
  problems: string[];
}

export interface AddressDTO {
  id: string;
  label: string | null;
  fullName: string;
  phone: string;
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  landmark: string | null;
  isDefault: boolean;
}
