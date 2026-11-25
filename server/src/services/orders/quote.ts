import type { Request } from 'express';
import { Prisma } from '@prisma/client';
import type { CheckoutQuoteInput, QuoteDTO, ShippingOptionDTO } from '@shared/cart';
import { prisma } from '../../lib/prisma';
import { badRequest } from '../../lib/errors';
import { buildCartView, findCart } from '../cart/cart';
import { computeTotals } from '../cart/pricing';
import { DIGITAL_OPTION, deliveryOption, pickupOption } from '../cart/shipping';

type QuoteInput = Omit<CheckoutQuoteInput, 'deliveryMethod'> & { deliveryMethod: 'DELIVERY' | 'PICKUP' | 'DIGITAL' };

/**
 * Authoritative checkout quote: re-prices the cart from the live catalog, re-checks stock and the
 * coupon, prices delivery from configured zones, and records the contact email on the cart
 * (abandoned-cart recovery). Used by both the quote endpoint and order placement, so the customer
 * is always charged exactly what they were shown.
 */
export async function computeQuote(req: Request, input: QuoteInput): Promise<QuoteDTO & { cartId: string }> {
  const cart = await findCart(req);
  if (!cart) throw badRequest('Your cart is empty.');
  await prisma.cart.update({ where: { id: cart.id }, data: { email: input.contact.email, lastActivityAt: new Date() } });

  const view = await buildCartView(cart.id, { userId: req.user?.id ?? null, email: req.user?.email ?? input.contact.email });
  const problems: string[] = [];
  if (!view.lines.length) problems.push('Your cart is empty.');
  if (!view.canCheckout) problems.push('Some items in your cart are unavailable or out of stock. Please review your cart.');
  if (view.couponIssue) problems.push(view.couponIssue);

  const afterDiscount = new Prisma.Decimal(view.totals.subtotal).minus(view.totals.discount);
  let shipping: ShippingOptionDTO | null = null;
  if (!view.hasPhysical) {
    shipping = DIGITAL_OPTION;
  } else if (input.deliveryMethod === 'DIGITAL') {
    problems.push('Your cart contains physical items. Choose delivery or pickup.');
  } else if (input.deliveryMethod === 'PICKUP') {
    shipping = await pickupOption(input.pickupLocationId!);
    if (!shipping) problems.push('That pickup location is not available. Please choose another.');
  } else {
    shipping = await deliveryOption(input.address!.state, input.address!.city, afterDiscount);
    if (!shipping) problems.push(`We don't currently deliver to ${input.address!.state}. Choose pickup or another address.`);
  }

  const totals = computeTotals({
    subtotal: new Prisma.Decimal(view.totals.subtotal),
    discount: new Prisma.Decimal(view.totals.discount),
    shipping: shipping ? new Prisma.Decimal(shipping.fee) : null,
    freeShipping: view.totals.freeShipping,
  });
  return {
    cartId: cart.id,
    cart: view,
    shipping: shipping ?? { method: input.deliveryMethod, id: '', label: 'Unavailable', fee: '0.00', freeApplied: false, etaDays: null },
    totals,
    problems,
  };
}
