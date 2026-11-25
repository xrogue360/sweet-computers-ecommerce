import crypto from 'node:crypto';
import type { Request } from 'express';
import { Prisma, type InventoryTxnType, type OrderStatus } from '@prisma/client';
import type { PlaceOrderInput, PlaceOrderResult } from '@shared/orders';
import { env, paystackMode } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { HttpError, badRequest, conflict } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { getPublicSettings } from '../settings';
import { lowStockAlert } from '../admin/inventory';
import { notifyBackInStock, notifyStaff } from '../engage';
import { issueEntitlements } from '../digital/entitlements';
import { initializeTransaction, toKobo } from '../payments/paystack';
import { computeQuote } from './quote';
import { orderAccessToken } from './access';
import { adminOrderLink, sendOrderEmail } from './emails';

type Tx = Prisma.TransactionClient;

/**
 * How long unpaid orders hold stock. Paystack payments complete in minutes; bank transfers
 * need time for the customer to pay and staff to check. Unpaid orders past their hold are
 * cancelled and their stock released (on access — there is no background worker).
 */
export const PAYSTACK_HOLD_MINUTES = 60;
export const TRANSFER_HOLD_HOURS = 48;

const ORDER_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function orderNumber(): string {
  const d = new Date();
  const ymd = `${String(d.getUTCFullYear()).slice(2)}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  const rnd = Array.from(crypto.randomBytes(5), (b) => ORDER_ALPHABET[b % ORDER_ALPHABET.length]).join('');
  return `SC${ymd}-${rnd}`;
}
const paystackReference = (orderNo: string) => `${orderNo}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

// ── Inventory helpers (all inside a transaction) ──

async function inventoryFor(tx: Tx, item: { productId: string | null; variantId: string | null; productType: string }) {
  if (item.productType === 'DIGITAL') return null;
  if (item.variantId) return tx.inventory.findUnique({ where: { variantId: item.variantId } });
  if (item.productId) return tx.inventory.findUnique({ where: { productId: item.productId } });
  return null;
}

async function logTxn(tx: Tx, inventoryId: string, type: InventoryTxnType, quantityChange: number, reservedChange: number, orderId: string, key: string, reason: string, actorId: string | null = null) {
  const inv = await tx.inventory.findUniqueOrThrow({ where: { id: inventoryId } });
  await tx.inventoryTransaction.create({
    data: { inventoryId, type, quantityChange, reservedChange, onHandAfter: inv.onHand, reservedAfter: inv.reserved, orderId, idempotencyKey: key, reason, actorId },
  });
}

/** Has this inventory movement already been applied for this order? */
async function applied(tx: Tx, key: string) {
  return Boolean(await tx.inventoryTransaction.findUnique({ where: { idempotencyKey: key }, select: { id: true } }));
}

/**
 * Reserves stock for one line. The UPDATE only succeeds while enough unreserved stock exists,
 * so two customers can never both buy the last unit.
 */
async function reserve(tx: Tx, inventoryId: string, qty: number, orderId: string, title: string) {
  const n = await tx.$executeRaw`UPDATE inventory SET reserved = reserved + ${qty}, version = version + 1 WHERE id = ${inventoryId} AND onHand - reserved >= ${qty}`;
  if (n !== 1) throw conflict(`Sorry — “${title}” just sold out or has fewer units left than you asked for. Please review your cart.`);
  await logTxn(tx, inventoryId, 'RESERVE', 0, qty, orderId, `reserve:${orderId}:${inventoryId}`, 'Reserved for unpaid order');
}

/** Releases an unpaid order's reservations (expiry / cancellation). Idempotent. */
async function releaseReservations(tx: Tx, orderId: string, reason: string, actorId: string | null) {
  const items = await tx.orderItem.findMany({ where: { orderId } });
  const released: string[] = [];
  for (const item of items) {
    const inv = await inventoryFor(tx, item);
    if (!inv || !inv.trackInventory) continue;
    if (!(await applied(tx, `reserve:${orderId}:${inv.id}`))) continue;
    const key = `release:${orderId}:${inv.id}`;
    if (await applied(tx, key) || await applied(tx, `sale:${orderId}:${inv.id}`)) continue;
    await tx.$executeRaw`UPDATE inventory SET reserved = GREATEST(reserved - ${item.quantity}, 0), version = version + 1 WHERE id = ${inv.id}`;
    await logTxn(tx, inv.id, 'RELEASE', 0, -item.quantity, orderId, key, reason, actorId);
    released.push(inv.id);
  }
  return released;
}

/**
 * Turns reservations into a sale when payment is confirmed. If the reservation had already
 * been released (customer paid after the hold expired), it tries to take the stock fresh;
 * lines that can't be fulfilled are reported so staff can restock or refund.
 */
async function commitStock(tx: Tx, orderId: string) {
  const items = await tx.orderItem.findMany({ where: { orderId } });
  const short: string[] = [];
  const touched: string[] = [];
  for (const item of items) {
    const inv = await inventoryFor(tx, item);
    if (!inv || !inv.trackInventory) continue;
    const key = `sale:${orderId}:${inv.id}`;
    if (await applied(tx, key)) continue;
    const held = (await applied(tx, `reserve:${orderId}:${inv.id}`)) && !(await applied(tx, `release:${orderId}:${inv.id}`));
    const n = held
      ? await tx.$executeRaw`UPDATE inventory SET onHand = onHand - ${item.quantity}, reserved = GREATEST(reserved - ${item.quantity}, 0), version = version + 1 WHERE id = ${inv.id} AND onHand >= ${item.quantity}`
      : await tx.$executeRaw`UPDATE inventory SET onHand = onHand - ${item.quantity}, version = version + 1 WHERE id = ${inv.id} AND onHand - reserved >= ${item.quantity}`;
    if (n !== 1) {
      short.push(`${item.title}${item.variantName ? ` (${item.variantName})` : ''} × ${item.quantity}`);
      continue;
    }
    await logTxn(tx, inv.id, 'SALE', -item.quantity, held ? -item.quantity : 0, orderId, key, 'Sold (payment confirmed)');
    touched.push(inv.id);
  }
  return { short, touched };
}

async function history(tx: Tx, orderId: string, status: OrderStatus, note: string | null, actorId: string | null = null) {
  await tx.orderStatusHistory.create({ data: { orderId, status, note: note?.slice(0, 500), actorId } });
}

// ── Placing an order ──

export async function placeOrder(req: Request, input: PlaceOrderInput & { paymentMethod: 'PAYSTACK' | 'BANK_TRANSFER' }): Promise<PlaceOrderResult> {
  const settings = await getPublicSettings();
  const bank = settings['bank.transfer'];
  if (input.paymentMethod === 'PAYSTACK' && paystackMode() === 'unconfigured') {
    throw badRequest('Card payment isn’t available yet. Please choose bank transfer.', { paymentMethod: ['Not available'] });
  }
  if (input.paymentMethod === 'BANK_TRANSFER' && !(bank.enabled && bank.bankName && bank.accountName && bank.accountNumber)) {
    throw badRequest('Bank transfer isn’t available yet. Please choose another payment method.', { paymentMethod: ['Not available'] });
  }

  await expireStaleOrders();
  const quote = await computeQuote(req, input);
  if (quote.problems.length) throw new HttpError(409, 'CHECKOUT_PROBLEMS', quote.problems[0]!, { checkout: quote.problems });
  if (Number(quote.totals.total) <= 0) throw badRequest('This order has nothing to pay. Please contact us to complete it.');

  const view = quote.cart;
  const holdMs = input.paymentMethod === 'PAYSTACK' ? PAYSTACK_HOLD_MINUTES * 60_000 : TRANSFER_HOLD_HOURS * 3_600_000;
  const pickup = input.deliveryMethod === 'PICKUP' && view.hasPhysical
    ? await prisma.pickupLocation.findUnique({ where: { id: input.pickupLocationId! } })
    : null;
  const deliveryMethod = view.hasPhysical ? input.deliveryMethod : 'DIGITAL';
  const shippingAddress: Prisma.InputJsonValue | undefined =
    deliveryMethod === 'DELIVERY' && input.address
      ? { kind: 'delivery', ...input.address, line2: input.address.line2 ?? null, landmark: input.address.landmark ?? null }
      : pickup
        ? { kind: 'pickup', pickupLocationId: pickup.id, name: pickup.name, address: pickup.address, city: pickup.city, state: pickup.state, phone: pickup.phone, openingHours: pickup.openingHours }
        : undefined;
  const contact = { fullName: input.contact.fullName.trim(), email: input.contact.email.trim().toLowerCase(), phone: input.contact.phone };

  // Line-level discounts: automatic promotions are recorded on the line; the coupon share is order-level.
  const lineRows = view.lines.map((l) => ({
    productId: l.productId,
    variantId: l.variantId,
    sku: l.sku,
    title: l.title,
    variantName: l.variantName,
    imageUrl: l.image?.url ?? null,
    productType: l.type,
    unitPrice: new Prisma.Decimal(l.unitPrice),
    quantity: l.quantity,
    discount: new Prisma.Decimal(l.promotion?.discount ?? 0),
    lineTotal: new Prisma.Decimal(l.lineTotal),
  }));

  const order = await prisma.$transaction(async (tx) => {
    let number = orderNumber();
    for (let i = 0; i < 5 && (await tx.order.findUnique({ where: { orderNumber: number }, select: { id: true } })); i++) number = orderNumber();

    const created = await tx.order.create({
      data: {
        orderNumber: number,
        userId: req.user?.id ?? null,
        email: contact.email,
        phone: contact.phone,
        customerName: contact.fullName,
        paymentMethod: input.paymentMethod,
        deliveryMethod,
        shippingAddress,
        deliveryInstructions: input.deliveryInstructions ?? null,
        deliveryZoneId: deliveryMethod === 'DELIVERY' && quote.shipping.id ? quote.shipping.id : null,
        subtotal: new Prisma.Decimal(quote.totals.subtotal),
        discountTotal: new Prisma.Decimal(quote.totals.discount),
        shippingTotal: new Prisma.Decimal(quote.totals.shipping ?? 0),
        taxTotal: new Prisma.Decimal(quote.totals.tax),
        grandTotal: new Prisma.Decimal(quote.totals.total),
        couponCode: view.coupon?.code ?? null,
        reservationExpiresAt: new Date(Date.now() + holdMs),
        items: { create: lineRows },
      },
      include: { items: true },
    });

    for (const item of created.items) {
      const inv = await inventoryFor(tx, item);
      if (inv && inv.trackInventory) await reserve(tx, inv.id, item.quantity, created.id, item.title);
    }

    if (view.coupon) {
      const coupon = await tx.coupon.findUnique({ where: { code: view.coupon.code } });
      if (coupon) {
        if (coupon.usageLimit !== null) {
          const { count } = await tx.coupon.updateMany({ where: { id: coupon.id, usedCount: { lt: coupon.usageLimit } }, data: { usedCount: { increment: 1 } } });
          if (count !== 1) throw conflict('That coupon has just reached its usage limit. Please remove it and try again.');
        } else {
          await tx.coupon.update({ where: { id: coupon.id }, data: { usedCount: { increment: 1 } } });
        }
        await tx.couponRedemption.create({
          data: { couponId: coupon.id, orderId: created.id, userId: req.user?.id ?? null, email: contact.email, amount: new Prisma.Decimal(view.couponDiscount) },
        });
      }
    }

    await tx.payment.create({
      data: {
        orderId: created.id,
        method: input.paymentMethod,
        amount: created.grandTotal,
        reference: input.paymentMethod === 'PAYSTACK' ? paystackReference(number) : number,
        isTestMode: input.paymentMethod === 'PAYSTACK' && paystackMode() === 'test',
      },
    });
    await history(tx, created.id, 'PENDING_PAYMENT', input.paymentMethod === 'PAYSTACK' ? 'Order placed — awaiting card payment' : 'Order placed — awaiting bank transfer');

    // The order now owns these items: empty the cart (saved-for-later items stay).
    await tx.cartItem.deleteMany({ where: { cartId: quote.cartId, savedForLater: false } });
    await tx.cart.update({ where: { id: quote.cartId }, data: { couponCode: null } });
    return created;
  }, { timeout: 20_000 });

  // Low-stock alerts for anything the reservation pushed to/below its threshold.
  const invs = await prisma.inventoryTransaction.findMany({ where: { orderId: order.id, type: 'RESERVE' }, include: { inventory: true } });
  for (const t of invs) {
    const avail = t.inventory.onHand - t.inventory.reserved;
    if (avail <= t.inventory.lowStockThreshold && avail + t.reservedChange > t.inventory.lowStockThreshold) void lowStockAlert(t.inventoryId);
  }

  const accessToken = orderAccessToken(order.orderNumber);
  if (input.paymentMethod === 'BANK_TRANSFER') {
    await sendOrderEmail(order, 'transfer_instructions');
    return { orderNumber: order.orderNumber, accessToken, authorizationUrl: null, paymentError: null };
  }
  try {
    const authorizationUrl = await startPaystack(order.id);
    return { orderNumber: order.orderNumber, accessToken, authorizationUrl, paymentError: null };
  } catch (err) {
    logger.warn({ err, orderId: order.id }, 'paystack initialise failed');
    return { orderNumber: order.orderNumber, accessToken, authorizationUrl: null, paymentError: err instanceof Error ? err.message : 'Payment could not be started.' };
  }
}

/**
 * Starts (or restarts) a Paystack checkout for an unpaid order. Each attempt gets a fresh
 * reference, as Paystack requires; older attempts are marked abandoned.
 */
export async function startPaystack(orderId: string): Promise<string> {
  const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { payments: { orderBy: { createdAt: 'desc' } } } });
  if (order.paymentMethod !== 'PAYSTACK') throw badRequest('This order is paid by bank transfer.');
  if (order.status !== 'PENDING_PAYMENT' || !['UNPAID', 'FAILED'].includes(order.paymentStatus)) throw conflict('This order can’t be paid right now.');

  let payment = order.payments.find((p) => p.method === 'PAYSTACK' && p.status === 'INITIALIZED');
  const used = await prisma.paymentEvent.count({ where: { paymentId: payment?.id ?? '__none__' } });
  if (!payment || used > 0) {
    await prisma.payment.updateMany({ where: { orderId, method: 'PAYSTACK', status: 'INITIALIZED' }, data: { status: 'ABANDONED' } });
    payment = await prisma.payment.create({
      data: { orderId, method: 'PAYSTACK', amount: order.grandTotal, reference: paystackReference(order.orderNumber), isTestMode: paystackMode() === 'test' },
    });
  }
  const init = await initializeTransaction({
    email: order.email,
    amountKobo: toKobo(order.grandTotal),
    reference: payment.reference,
    callbackUrl: `${env.APP_URL}/order/${order.orderNumber}?t=${orderAccessToken(order.orderNumber)}`,
    metadata: { orderNumber: order.orderNumber, orderId: order.id, cancel_action: `${env.APP_URL}/order/${order.orderNumber}?t=${orderAccessToken(order.orderNumber)}` },
  });
  // Paying again extends the hold so the stock isn't released mid-payment.
  const minHold = new Date(Date.now() + 30 * 60_000);
  if (!order.reservationExpiresAt || order.reservationExpiresAt < minHold) {
    await prisma.order.update({ where: { id: orderId }, data: { reservationExpiresAt: minHold } });
  }
  return init.authorization_url;
}

// ── Payment confirmation ──

export interface ConfirmInput {
  source: 'paystack_verify' | 'paystack_webhook' | 'manual';
  amountKobo?: number;
  currency?: string;
  providerTransactionId?: string | null;
  channel?: string | null;
  paidAt?: Date | null;
  actorId?: string | null;
}

/**
 * Marks a payment successful and the order paid — exactly once, however many times it is
 * called (verify redirect, webhook retries, staff double-click). Amount and currency are
 * checked against what the order expects; a mismatch is held for staff instead of accepted.
 */
export async function confirmPayment(paymentId: string, input: ConfirmInput): Promise<{ changed: boolean; reason?: string }> {
  const outcome = await prisma.$transaction(async (tx) => {
    // Lock the payment row so concurrent confirmations serialise.
    await tx.$queryRaw`SELECT id FROM payments WHERE id = ${paymentId} FOR UPDATE`;
    const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { order: true } });
    if (payment.status === 'SUCCESS') return { changed: false as const };
    const order = payment.order;

    if (input.source !== 'manual') {
      const expected = toKobo(payment.amount);
      if (input.amountKobo !== expected || (input.currency ?? 'NGN') !== 'NGN') {
        const reason = `Amount mismatch: expected ${expected} kobo NGN, Paystack reported ${input.amountKobo ?? '?'} ${input.currency ?? '?'}`;
        await tx.payment.update({ where: { id: payment.id }, data: { status: 'PENDING_VERIFICATION', failureReason: reason, providerTransactionId: input.providerTransactionId ?? undefined } });
        await tx.order.update({ where: { id: order.id }, data: { paymentStatus: 'AWAITING_VERIFICATION' } });
        return { changed: false as const, mismatch: reason, orderId: order.id, orderNumber: order.orderNumber };
      }
    }

    const now = new Date();
    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: 'SUCCESS',
        paidAt: input.paidAt ?? now,
        providerTransactionId: input.providerTransactionId ?? undefined,
        channel: input.channel ?? undefined,
        confirmedById: input.actorId ?? null,
        confirmedAt: input.source === 'manual' ? now : null,
        failureReason: null,
      },
    });
    // Any other open attempt for this order is now irrelevant.
    await tx.payment.updateMany({ where: { orderId: order.id, id: { not: payment.id }, status: 'INITIALIZED' }, data: { status: 'ABANDONED' } });

    const { short, touched } = await commitStock(tx, order.id);
    const wasCancelled = order.status === 'CANCELLED';
    const note = short.length
      ? `Paid, but stock was short for: ${short.join('; ')}. Restock or refund.`
      : wasCancelled
        ? 'Paid after the reservation had expired; stock was still available, so the order was reinstated.'
        : input.source === 'manual' ? 'Bank transfer confirmed by staff' : 'Card payment confirmed by Paystack';
    await tx.order.update({
      where: { id: order.id },
      data: {
        paymentStatus: 'PAID',
        status: 'PAYMENT_CONFIRMED',
        stockCommittedAt: short.length ? null : now,
        reservationExpiresAt: null,
        cancelReason: wasCancelled ? null : undefined,
        notes: short.length ? [order.notes, `⚠ ${note}`].filter(Boolean).join('\n') : undefined,
      },
    });
    await history(tx, order.id, 'PAYMENT_CONFIRMED', note, input.actorId ?? null);

    // Invoice is issued once, at payment.
    if (!(await tx.invoice.findUnique({ where: { orderId: order.id } }))) {
      const s = await getPublicSettings();
      const seq = (await tx.invoice.count()) + 1;
      await tx.invoice.create({
        data: {
          orderId: order.id,
          invoiceNumber: `INV-${now.getUTCFullYear()}-${String(seq).padStart(6, '0')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
          sellerSnapshot: { name: s['store.name'], address: s['contact.address'], email: s['contact.email'], phone: s['contact.phone'], logoUrl: s['store.logoUrl'] },
        },
      });
    }
    return { changed: true as const, short, touched, orderId: order.id, orderNumber: order.orderNumber };
  }, { timeout: 20_000 });

  if ('mismatch' in outcome && outcome.mismatch) {
    await notifyStaff('payment_mismatch', `Payment needs checking: ${outcome.orderNumber}`, outcome.mismatch, adminOrderLink(outcome.orderId));
    return { changed: false, reason: outcome.mismatch };
  }
  if (!outcome.changed) return { changed: false };

  // Side effects after commit (each one is safe to repeat and never throws).
  const order = await prisma.order.findUniqueOrThrow({ where: { id: outcome.orderId }, include: { items: true } });
  await issueEntitlements(order.id).catch((err: unknown) => logger.error({ err, orderId: order.id }, 'issueEntitlements failed'));
  await sendOrderEmail(order, 'paid');
  await notifyStaff(
    outcome.short?.length ? 'order_stock_short' : 'new_order',
    outcome.short?.length ? `Paid order short on stock: ${order.orderNumber}` : `New paid order ${order.orderNumber}`,
    outcome.short?.length ? `Stock was short for: ${outcome.short.join('; ')}. Restock or refund.` : `${order.customerName} paid ₦${Number(order.grandTotal).toLocaleString('en-NG')} (${order.paymentMethod === 'PAYSTACK' ? 'Paystack' : 'bank transfer'}).`,
    adminOrderLink(order.id),
  );
  return { changed: true };
}

// ── Expiry and cancellation ──

/** Cancels unpaid orders whose stock hold has passed and releases their stock. Cheap; called on access. */
export async function expireStaleOrders(limit = 20) {
  const stale = await prisma.order.findMany({
    where: { status: 'PENDING_PAYMENT', paymentStatus: { in: ['UNPAID', 'FAILED'] }, reservationExpiresAt: { lt: new Date() } },
    select: { id: true },
    take: limit,
  });
  for (const o of stale) {
    try {
      await cancelOrder(o.id, { reason: 'Payment wasn’t completed in time, so the items were released.', actorId: null, restock: true, notify: false, expired: true });
    } catch (err) {
      logger.warn({ err, orderId: o.id }, 'order expiry failed');
    }
  }
}

/**
 * Cancels an order. Unpaid: reservations are released and any coupon use is returned.
 * Paid (staff only): stock that was sold is put back if `restock`, and the order is flagged
 * for refund — refunds themselves are made in Paystack/the bank and then recorded.
 */
export async function cancelOrder(orderId: string, opts: { reason: string; actorId: string | null; restock: boolean; notify: boolean; expired?: boolean }) {
  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
    const order = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
    if (order.status === 'CANCELLED') return { changed: false as const, released: [] as string[] };
    if (['SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'RETURNED', 'REFUNDED'].includes(order.status)) {
      throw conflict('This order has already shipped, so it can’t be cancelled. Use a return instead.');
    }
    if (opts.expired && order.paymentStatus !== 'UNPAID' && order.paymentStatus !== 'FAILED') return { changed: false as const, released: [] };

    const released = await releaseReservations(tx, order.id, opts.reason, opts.actorId);
    if (order.paymentStatus === 'PAID' && opts.restock) {
      const items = await tx.orderItem.findMany({ where: { orderId } });
      for (const item of items) {
        const inv = await inventoryFor(tx, item);
        if (!inv || !inv.trackInventory || !(await applied(tx, `sale:${orderId}:${inv.id}`))) continue;
        const key = `cancel-restock:${orderId}:${inv.id}`;
        if (await applied(tx, key)) continue;
        await tx.inventory.update({ where: { id: inv.id }, data: { onHand: { increment: item.quantity }, version: { increment: 1 } } });
        await logTxn(tx, inv.id, 'CANCEL_RESTOCK', item.quantity, 0, orderId, key, opts.reason, opts.actorId);
        released.push(inv.id);
      }
    }
    if (order.paymentStatus !== 'PAID') {
      // Coupon use only counts for orders that go ahead.
      const redemptions = await tx.couponRedemption.findMany({ where: { orderId } });
      for (const r of redemptions) {
        await tx.coupon.updateMany({ where: { id: r.couponId, usedCount: { gt: 0 } }, data: { usedCount: { decrement: 1 } } });
        await tx.couponRedemption.delete({ where: { id: r.id } });
      }
      await tx.payment.updateMany({ where: { orderId, status: { in: ['INITIALIZED', 'PENDING_VERIFICATION'] } }, data: { status: 'ABANDONED' } });
    }
    await tx.order.update({
      where: { id: orderId },
      data: { status: 'CANCELLED', fulfillmentStatus: 'CANCELLED', cancelReason: opts.reason.slice(0, 500), reservationExpiresAt: null },
    });
    await history(tx, orderId, 'CANCELLED', opts.reason, opts.actorId);
    return { changed: true as const, released };
  }, { timeout: 20_000 });

  if (result.changed) {
    for (const id of result.released) void notifyBackInStock(id);
    if (opts.notify) {
      const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
      await sendOrderEmail(order, 'cancelled', { reason: opts.reason });
    }
  }
  return result.changed;
}
