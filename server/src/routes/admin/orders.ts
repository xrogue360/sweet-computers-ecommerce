import { Router } from 'express';
import { Prisma, type OrderStatus, type ShipmentStatus } from '@prisma/client';
import {
  FULFILMENT_FLOW,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  adminCancelSchema,
  adminNotesSchema,
  adminRefundSchema,
  adminRejectTransferSchema,
  adminStatusSchema,
  type AdminOrderRow,
} from '@shared/orders';
import { requirePermission } from '../../auth/middleware';
import { prisma } from '../../lib/prisma';
import { badRequest, conflict, notFound } from '../../lib/errors';
import { parse } from '../../middleware/validate';
import { audit } from '../../services/audit';
import { sendOrderEmail } from '../../services/orders/emails';
import { cancelOrder, confirmPayment, expireStaleOrders } from '../../services/orders/orders';
import { orderInclude, serializeAdminOrder } from '../../services/orders/serialize';

export const adminOrdersRouter = Router();

adminOrdersRouter.get('/orders', requirePermission('orders.read'), async (req, res) => {
  await expireStaleOrders();
  const page = Math.max(1, Number(req.query.page) || 1);
  const take = 25;
  const q = String(req.query.q ?? '').trim().slice(0, 100);
  const status = String(req.query.status ?? '');
  const payment = String(req.query.payment ?? '');
  const where: Prisma.OrderWhereInput = {
    ...(q ? { OR: [{ orderNumber: { contains: q } }, { email: { contains: q } }, { customerName: { contains: q } }, { phone: { contains: q } }] } : {}),
    ...((ORDER_STATUSES as readonly string[]).includes(status) ? { status: status as OrderStatus } : {}),
    ...((PAYMENT_STATUSES as readonly string[]).includes(payment) ? { paymentStatus: payment as (typeof PAYMENT_STATUSES)[number] } : {}),
    ...(req.query.attention === '1' ? { OR: [{ paymentStatus: 'AWAITING_VERIFICATION' }, { cancelRequestedAt: { not: null }, status: { notIn: ['CANCELLED', 'REFUNDED'] } }] } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.order.findMany({
      where,
      orderBy: { placedAt: 'desc' },
      skip: (page - 1) * take,
      take,
      select: { id: true, orderNumber: true, customerName: true, email: true, status: true, paymentStatus: true, paymentMethod: true, deliveryMethod: true, grandTotal: true, placedAt: true, _count: { select: { items: true } } },
    }),
    prisma.order.count({ where }),
  ]);
  const orders: AdminOrderRow[] = rows.map((o) => ({
    id: o.id, orderNumber: o.orderNumber, customerName: o.customerName, email: o.email, status: o.status, paymentStatus: o.paymentStatus,
    paymentMethod: o.paymentMethod, deliveryMethod: o.deliveryMethod, grandTotal: o.grandTotal.toFixed(2), itemCount: o._count.items, placedAt: o.placedAt.toISOString(),
  }));
  res.json({ orders, total, page, pageCount: Math.max(1, Math.ceil(total / take)) });
});

async function loadAdminOrder(id: string) {
  const o = await prisma.order.findUnique({ where: { id }, include: orderInclude });
  if (!o) throw notFound('Order not found.');
  const actorIds = [...new Set(o.statusHistory.map((h) => h.actorId).filter((x): x is string => Boolean(x)))];
  const actors = new Map(
    (await prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, firstName: true, lastName: true } })).map((u) => [u.id, `${u.firstName} ${u.lastName}`]),
  );
  return serializeAdminOrder(o, actors);
}

adminOrdersRouter.get('/orders/:id', requirePermission('orders.read'), async (req, res) => {
  res.json({ order: await loadAdminOrder(String(req.params.id)) });
});

/** Moves a paid order along the fulfilment flow (forward only), recording shipments and emailing the customer. */
adminOrdersRouter.post('/orders/:id/status', requirePermission('orders.write'), async (req, res) => {
  const input = parse(adminStatusSchema, req.body);
  const id = String(req.params.id);
  const order = await prisma.order.findUnique({ where: { id }, include: { items: true, shipments: true } });
  if (!order) throw notFound('Order not found.');
  if (order.paymentStatus !== 'PAID') throw conflict('Only paid orders can be fulfilled. Confirm the payment first.');
  if (['CANCELLED', 'REFUNDED', 'RETURNED'].includes(order.status)) throw conflict('This order is closed.');
  const from = FULFILMENT_FLOW.indexOf(order.status as (typeof FULFILMENT_FLOW)[number]);
  const to = FULFILMENT_FLOW.indexOf(input.status);
  if (to <= from) throw badRequest('Orders only move forward. Choose a later step.');
  if (order.deliveryMethod !== 'DELIVERY' && (input.status === 'SHIPPED' || input.status === 'OUT_FOR_DELIVERY')) {
    throw badRequest(order.deliveryMethod === 'PICKUP' ? 'Pickup orders go from Packed (ready for pickup) to Delivered (collected).' : 'Digital orders don’t ship.');
  }

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.order.update({ where: { id }, data: { status: input.status, fulfillmentStatus: input.status } });
    await tx.orderStatusHistory.create({ data: { orderId: id, status: input.status, note: input.note || null, actorId: req.user!.id } });
    const shipmentStatus = (['PACKED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const).includes(input.status as never) ? (input.status as ShipmentStatus) : null;
    if (shipmentStatus && order.deliveryMethod === 'DELIVERY') {
      const existing = order.shipments[0];
      const data = {
        status: shipmentStatus,
        carrier: input.carrier || existing?.carrier || 'internal',
        trackingReference: input.trackingReference || existing?.trackingReference || null,
        trackingUrl: input.trackingUrl || existing?.trackingUrl || null,
        shippedAt: input.status === 'SHIPPED' ? now : existing?.shippedAt ?? null,
        deliveredAt: input.status === 'DELIVERED' ? now : null,
      };
      if (existing) await tx.shipment.update({ where: { id: existing.id }, data });
      else await tx.shipment.create({ data: { orderId: id, ...data } });
    }
  });
  await audit(req, 'order.status', { entityType: 'order', entityId: id, metadata: { from: order.status, to: input.status } });
  if (input.notifyCustomer) {
    const fresh = await prisma.order.findUniqueOrThrow({ where: { id }, include: { items: true, shipments: true } });
    const s = fresh.shipments[0];
    const tracking = s ? [s.carrier !== 'internal' ? s.carrier : null, s.trackingReference, s.trackingUrl].filter(Boolean).join(' · ') || null : null;
    await sendOrderEmail(fresh, input.status, { tracking });
  }
  res.json({ order: await loadAdminOrder(id) });
});

adminOrdersRouter.post('/orders/:id/payments/:paymentId/confirm', requirePermission('payments.verify'), async (req, res) => {
  const id = String(req.params.id);
  const payment = await prisma.payment.findFirst({ where: { id: String(req.params.paymentId), orderId: id } });
  if (!payment) throw notFound('Payment not found.');
  if (payment.status === 'SUCCESS') throw conflict('This payment is already confirmed.');
  if (payment.method === 'PAYSTACK' && !payment.failureReason) {
    throw badRequest('Card payments are confirmed automatically by Paystack. Only confirm one by hand if Paystack shows it as paid but the store didn’t update.');
  }
  await confirmPayment(payment.id, { source: 'manual', actorId: req.user!.id });
  await audit(req, 'payment.confirmed_manually', { entityType: 'order', entityId: id, metadata: { paymentId: payment.id, method: payment.method, amount: payment.amount.toFixed(2) } });
  res.json({ order: await loadAdminOrder(id) });
});

adminOrdersRouter.post('/orders/:id/payments/:paymentId/reject', requirePermission('payments.verify'), async (req, res) => {
  const { reason } = parse(adminRejectTransferSchema, req.body);
  const id = String(req.params.id);
  const payment = await prisma.payment.findFirst({ where: { id: String(req.params.paymentId), orderId: id } });
  if (!payment || payment.status !== 'PENDING_VERIFICATION') throw conflict('Only payments waiting for verification can be rejected.');
  const order = await prisma.$transaction(async (tx) => {
    await tx.payment.update({ where: { id: payment.id }, data: { status: 'FAILED', failureReason: reason } });
    const o = await tx.order.update({
      where: { id },
      // Give the customer a fresh window to sort it out before the stock is released.
      data: { paymentStatus: 'UNPAID', reservationExpiresAt: new Date(Date.now() + 24 * 3_600_000) },
      include: { items: true },
    });
    // A new transfer record so the customer can report again.
    await tx.payment.create({ data: { orderId: id, method: 'BANK_TRANSFER', amount: o.grandTotal, reference: `${o.orderNumber}-R${Date.now().toString(36).toUpperCase()}` } });
    await tx.orderStatusHistory.create({ data: { orderId: id, status: o.status, note: `Transfer not verified: ${reason}`, actorId: req.user!.id } });
    return o;
  });
  await sendOrderEmail(order, 'transfer_rejected', { reason });
  await audit(req, 'payment.rejected', { entityType: 'order', entityId: id, metadata: { paymentId: payment.id, reason } });
  res.json({ order: await loadAdminOrder(id) });
});

adminOrdersRouter.post('/orders/:id/cancel', requirePermission('orders.refund'), async (req, res) => {
  const input = parse(adminCancelSchema, req.body);
  const id = String(req.params.id);
  const changed = await cancelOrder(id, { reason: input.reason, actorId: req.user!.id, restock: input.restock, notify: true });
  if (!changed) throw conflict('This order is already cancelled.');
  await audit(req, 'order.cancelled', { entityType: 'order', entityId: id, metadata: { reason: input.reason, restock: input.restock } });
  res.json({ order: await loadAdminOrder(id) });
});

/**
 * Records a refund that staff made in the Paystack dashboard or by bank transfer. The store
 * doesn't move money itself; this keeps the order, reports and the customer informed.
 */
adminOrdersRouter.post('/orders/:id/refund', requirePermission('orders.refund'), async (req, res) => {
  const input = parse(adminRefundSchema, req.body);
  const id = String(req.params.id);
  const order = await prisma.order.findUnique({ where: { id }, include: { items: true, payments: true } });
  if (!order) throw notFound('Order not found.');
  if (!['PAID', 'PARTIALLY_REFUNDED'].includes(order.paymentStatus)) throw conflict('Only paid orders can be refunded.');
  const already = await prisma.orderStatusHistory.findMany({ where: { orderId: id, note: { startsWith: 'Refund recorded:' } }, select: { note: true } });
  const refundedSoFar = already.reduce((s, h) => s + (Number(/₦([\d.]+)/.exec(h.note ?? '')?.[1]) || 0), 0);
  const amount = new Prisma.Decimal(input.amount).toDecimalPlaces(2);
  const remaining = order.grandTotal.minus(refundedSoFar);
  if (amount.greaterThan(remaining)) throw badRequest(`That’s more than the ₦${remaining.toFixed(2)} left to refund.`, { amount: ['Too much'] });
  const full = amount.equals(remaining);
  await prisma.$transaction(async (tx) => {
    await tx.order.update({ where: { id }, data: { paymentStatus: full ? 'REFUNDED' : 'PARTIALLY_REFUNDED', status: full ? 'REFUNDED' : undefined } });
    if (full) await tx.payment.updateMany({ where: { orderId: id, status: 'SUCCESS' }, data: { status: 'REFUNDED' } });
    await tx.orderStatusHistory.create({ data: { orderId: id, status: full ? 'REFUNDED' : order.status, note: `Refund recorded: ₦${amount.toFixed(2)} — ${input.note}`, actorId: req.user!.id } });
  });
  await sendOrderEmail(order, 'refunded', { amount: amount.toFixed(2) });
  await audit(req, 'order.refund_recorded', { entityType: 'order', entityId: id, metadata: { amount: amount.toFixed(2), full, note: input.note } });
  res.json({ order: await loadAdminOrder(id) });
});

adminOrdersRouter.patch('/orders/:id/notes', requirePermission('orders.write'), async (req, res) => {
  const { notes } = parse(adminNotesSchema, req.body);
  const id = String(req.params.id);
  await prisma.order.update({ where: { id }, data: { notes: notes || null } }).catch(() => {
    throw notFound('Order not found.');
  });
  res.json({ order: await loadAdminOrder(id) });
});

/** Dismisses a customer's cancellation request (e.g. already packed) and records why. */
adminOrdersRouter.post('/orders/:id/decline-cancel', requirePermission('orders.write'), async (req, res) => {
  const { reason } = parse(adminRejectTransferSchema, req.body);
  const id = String(req.params.id);
  const order = await prisma.order.findUnique({ where: { id } });
  if (!order?.cancelRequestedAt) throw conflict('There’s no open cancellation request.');
  await prisma.$transaction([
    prisma.order.update({ where: { id }, data: { cancelRequestedAt: null } }),
    prisma.orderStatusHistory.create({ data: { orderId: id, status: order.status, note: `Cancellation request declined: ${reason}`, actorId: req.user!.id } }),
  ]);
  res.json({ order: await loadAdminOrder(id) });
});
