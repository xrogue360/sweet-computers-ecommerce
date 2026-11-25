import { Prisma } from '@prisma/client';
import type { TotalsDTO } from '@shared/cart';

/**
 * Pure money logic (no DB). All arithmetic uses Prisma.Decimal; results are rounded to kobo.
 * Taxes: no tax is added on top of listed prices (the store's tax policy is an admin decision
 * for a later phase); `tax` is always reported explicitly as 0.00 rather than guessed.
 */

const ZERO = new Prisma.Decimal(0);
const round = (d: Prisma.Decimal) => d.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

export interface CouponRule {
  code: string;
  discountType: 'PERCENTAGE' | 'FIXED' | 'FREE_SHIPPING';
  value: Prisma.Decimal;
  maxDiscount: Prisma.Decimal | null;
  minSpend: Prisma.Decimal | null;
  usageLimit: number | null;
  perCustomerLimit: number | null;
  usedCount: number;
  startsAt: Date | null;
  expiresAt: Date | null;
  isActive: boolean;
}

export type CouponResult =
  | { ok: true; discount: Prisma.Decimal; freeShipping: boolean }
  | { ok: false; reason: string };

/** Validates a coupon against the current subtotal. Never yields a discount above the subtotal. */
export function evaluateCoupon(
  c: CouponRule,
  ctx: { subtotal: Prisma.Decimal; now?: Date; usedByCustomer?: number },
): CouponResult {
  const now = ctx.now ?? new Date();
  if (!c.isActive) return { ok: false, reason: 'This coupon is not active.' };
  if (c.startsAt && c.startsAt > now) return { ok: false, reason: 'This coupon is not valid yet.' };
  if (c.expiresAt && c.expiresAt <= now) return { ok: false, reason: 'This coupon has expired.' };
  if (c.usageLimit !== null && c.usedCount >= c.usageLimit) return { ok: false, reason: 'This coupon has reached its usage limit.' };
  if (c.perCustomerLimit !== null && (ctx.usedByCustomer ?? 0) >= c.perCustomerLimit) {
    return { ok: false, reason: 'You have already used this coupon the maximum number of times.' };
  }
  if (ctx.subtotal.lte(0)) return { ok: false, reason: 'Add items to your cart to use a coupon.' };
  if (c.minSpend && ctx.subtotal.lt(c.minSpend)) {
    return { ok: false, reason: `Spend at least ₦${c.minSpend.toNumber().toLocaleString('en-NG')} to use this coupon.` };
  }

  if (c.discountType === 'FREE_SHIPPING') return { ok: true, discount: ZERO, freeShipping: true };

  let discount =
    c.discountType === 'PERCENTAGE'
      ? ctx.subtotal.times(Prisma.Decimal.min(Prisma.Decimal.max(c.value, 0), 100)).div(100)
      : Prisma.Decimal.max(c.value, 0);
  if (c.maxDiscount && discount.gt(c.maxDiscount)) discount = c.maxDiscount;
  discount = Prisma.Decimal.min(round(discount), ctx.subtotal);
  return { ok: true, discount, freeShipping: false };
}

export function computeTotals(input: {
  subtotal: Prisma.Decimal;
  discount: Prisma.Decimal;
  shipping: Prisma.Decimal | null;
  freeShipping: boolean;
}): TotalsDTO {
  const subtotal = round(input.subtotal);
  const discount = Prisma.Decimal.min(round(Prisma.Decimal.max(input.discount, 0)), subtotal);
  const shipping = input.shipping === null ? null : input.freeShipping ? ZERO : round(Prisma.Decimal.max(input.shipping, 0));
  const total = Prisma.Decimal.max(subtotal.minus(discount).plus(shipping ?? 0), 0);
  return {
    subtotal: subtotal.toFixed(2),
    discount: discount.toFixed(2),
    shipping: shipping === null ? null : shipping.toFixed(2),
    tax: '0.00',
    total: round(total).toFixed(2),
    freeShipping: input.freeShipping,
  };
}
