import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { computeTotals, evaluateCoupon, type CouponRule } from '../../src/services/cart/pricing';
import { quantityCap } from '../../src/services/cart/cart';
import { addressSchema, checkoutQuoteSchema } from '@shared/cart';

const D = (n: number) => new Prisma.Decimal(n);
const coupon = (over: Partial<CouponRule> = {}): CouponRule => ({
  code: 'X', discountType: 'PERCENTAGE', value: D(10), maxDiscount: null, minSpend: null, usageLimit: null,
  perCustomerLimit: null, usedCount: 0, startsAt: null, expiresAt: null, isActive: true, ...over,
});

describe('coupon evaluation', () => {
  it('applies percentage, fixed and free-shipping coupons', () => {
    expect(evaluateCoupon(coupon(), { subtotal: D(50000) })).toEqual({ ok: true, discount: D(5000), freeShipping: false });
    expect(evaluateCoupon(coupon({ discountType: 'FIXED', value: D(3000) }), { subtotal: D(50000) })).toMatchObject({ ok: true, discount: D(3000) });
    expect(evaluateCoupon(coupon({ discountType: 'FREE_SHIPPING', value: D(0) }), { subtotal: D(10) })).toMatchObject({ ok: true, freeShipping: true });
  });
  it('caps by maxDiscount and never exceeds the subtotal (no negative totals)', () => {
    expect(evaluateCoupon(coupon({ maxDiscount: D(2000) }), { subtotal: D(50000) })).toMatchObject({ discount: D(2000) });
    expect(evaluateCoupon(coupon({ discountType: 'FIXED', value: D(9000) }), { subtotal: D(5000) })).toMatchObject({ discount: D(5000) });
    expect(evaluateCoupon(coupon({ value: D(250) }), { subtotal: D(800) })).toMatchObject({ discount: D(800) });
  });
  it('rounds percentage discounts to kobo', () => {
    expect(evaluateCoupon(coupon({ value: D(7.5) }), { subtotal: D(333.33) })).toMatchObject({ discount: D(25) });
  });
  it('rejects inactive, not-yet-valid, expired, exhausted, per-customer and min-spend violations', () => {
    const now = new Date('2026-06-01T00:00:00Z');
    const ctx = { subtotal: D(10000), now };
    expect(evaluateCoupon(coupon({ isActive: false }), ctx).ok).toBe(false);
    expect(evaluateCoupon(coupon({ startsAt: new Date('2026-07-01') }), ctx).ok).toBe(false);
    expect(evaluateCoupon(coupon({ expiresAt: new Date('2026-05-31') }), ctx).ok).toBe(false);
    expect(evaluateCoupon(coupon({ expiresAt: now }), ctx).ok).toBe(false);
    expect(evaluateCoupon(coupon({ usageLimit: 5, usedCount: 5 }), ctx).ok).toBe(false);
    expect(evaluateCoupon(coupon({ perCustomerLimit: 1 }), { ...ctx, usedByCustomer: 1 }).ok).toBe(false);
    const minSpend = evaluateCoupon(coupon({ minSpend: D(20000) }), ctx);
    expect(minSpend).toMatchObject({ ok: false });
    expect(minSpend.ok === false && minSpend.reason).toContain('20,000');
    expect(evaluateCoupon(coupon(), { subtotal: D(0) }).ok).toBe(false);
  });
});

describe('totals', () => {
  it('adds shipping, applies free shipping and reports unknown shipping as null', () => {
    expect(computeTotals({ subtotal: D(78000), discount: D(7800), shipping: D(2000), freeShipping: false })).toEqual({
      subtotal: '78000.00', discount: '7800.00', shipping: '2000.00', tax: '0.00', total: '72200.00', freeShipping: false,
    });
    expect(computeTotals({ subtotal: D(100), discount: D(0), shipping: D(2000), freeShipping: true }).total).toBe('100.00');
    expect(computeTotals({ subtotal: D(100), discount: D(0), shipping: null, freeShipping: false }).shipping).toBeNull();
  });
  it('clamps discounts so the total can never be negative', () => {
    expect(computeTotals({ subtotal: D(100), discount: D(500), shipping: D(0), freeShipping: false })).toMatchObject({ discount: '100.00', total: '0.00' });
    expect(computeTotals({ subtotal: D(100), discount: D(-50), shipping: D(-10), freeShipping: false })).toMatchObject({ discount: '0.00', shipping: '0.00', total: '100.00' });
  });
});

describe('quantity caps', () => {
  const inv = (onHand: number, reserved = 0, trackInventory = true) => ({ onHand, reserved, lowStockThreshold: 3, trackInventory });
  it('uses real availability, not the display status', () => {
    expect(quantityCap(inv(50), 'PHYSICAL')).toBe(20); // line cap
    expect(quantityCap(inv(7), 'PHYSICAL')).toBe(7); // "in stock" for display, but only 7 purchasable
    expect(quantityCap(inv(7, 5), 'PHYSICAL')).toBe(2);
    expect(quantityCap(inv(0, 0, false), 'PHYSICAL')).toBe(20);
    expect(quantityCap(null, 'PHYSICAL')).toBe(0);
    expect(quantityCap(null, 'DIGITAL')).toBe(5);
  });
});

describe('checkout validation', () => {
  const contact = { fullName: 'Ada Obi', email: 'ada@example.test', phone: '08031234567' };
  it('requires an address for delivery and a location for pickup', () => {
    expect(checkoutQuoteSchema.safeParse({ contact, deliveryMethod: 'DELIVERY' }).success).toBe(false);
    expect(checkoutQuoteSchema.safeParse({ contact, deliveryMethod: 'PICKUP' }).success).toBe(false);
    expect(checkoutQuoteSchema.safeParse({ contact, deliveryMethod: 'DIGITAL' }).success).toBe(true);
  });
  it('validates Nigerian states and phone numbers in addresses', () => {
    const base = { fullName: 'Ada Obi', phone: '08031234567', line1: '12 Sample Street', city: 'Ikeja', state: 'Lagos' };
    expect(addressSchema.safeParse(base).success).toBe(true);
    expect(addressSchema.safeParse({ ...base, state: 'California' }).success).toBe(false);
    expect(addressSchema.safeParse({ ...base, phone: '12345' }).success).toBe(false);
  });
});
