import express, { Router, type Request } from 'express';
import { Prisma } from '@prisma/client';
import { cancelOrderSchema, placeOrderSchema, transferSentSchema, verifyPaymentSchema } from '@shared/orders';
import { prisma } from '../lib/prisma';
import { badRequest, conflict, notFound } from '../lib/errors';
import { logger } from '../lib/logger';
import { parse } from '../middleware/validate';
import { rateLimit } from '../middleware/rateLimit';
import { notifyStaff } from '../services/engage';
import { escapeHtml } from '../services/email/templates';
import { validWebhookSignature, verifyTransaction } from '../services/payments/paystack';
import { canAccessOrder } from '../services/orders/access';
import { adminOrderLink, sendOrderEmail } from '../services/orders/emails';
import { cancelOrder, confirmPayment, expireStaleOrders, placeOrder, startPaystack } from '../services/orders/orders';
import { orderInclude, serializeOrder } from '../services/orders/serialize';

export const ordersRouter = Router();

/** Loads an order the requester may access (owner or valid access token); 404 otherwise. */
async function accessibleOrder(req: Request) {
  const order = await prisma.order.findUnique({ where: { orderNumber: String(req.params.orderNumber).toUpperCase() }, include: orderInclude });
  if (!order || !canAccessOrder(req, order, req.query.t)) throw notFound('We couldn’t find that order. Check the link in your email, or sign in to see your orders.');
  return order;
}

const reload = async (id: string) => serializeOrder(await prisma.order.findUniqueOrThrow({ where: { id }, include: orderInclude }));

ordersRouter.post('/checkout/place', rateLimit({ name: 'place-order', max: 15, windowSeconds: 600 }), async (req, res) => {
  const input = parse(placeOrderSchema, req.body);
  const result = await placeOrder(req, input);
  res.status(201).json(result);
});

ordersRouter.get('/orders/:orderNumber', async (req, res) => {
  await expireStaleOrders(5);
  const order = await accessibleOrder(req);
  res.json({ order: await serializeOrder(order) });
});

/** (Re)starts Paystack checkout for an unpaid order and returns the page to send the customer to. */
ordersRouter.post('/orders/:orderNumber/pay', rateLimit({ name: 'order-pay', max: 20, windowSeconds: 600 }), async (req, res) => {
  const order = await accessibleOrder(req);
  res.json({ authorizationUrl: await startPaystack(order.id) });
});

/**
 * Called when Paystack sends the customer back. We ask Paystack directly whether the
 * transaction succeeded — the redirect itself proves nothing.
 */
ordersRouter.post('/orders/:orderNumber/verify-payment', rateLimit({ name: 'order-verify', max: 30, windowSeconds: 600 }), async (req, res) => {
  const { reference } = parse(verifyPaymentSchema, req.body);
  const order = await accessibleOrder(req);
  const payment = order.payments.find((p) => p.reference === reference && p.method === 'PAYSTACK');
  if (!payment) throw badRequest('That payment reference doesn’t belong to this order.');
  if (payment.status !== 'SUCCESS') {
    const trx = await verifyTransaction(reference);
    if (trx.status === 'success') {
      await confirmPayment(payment.id, {
        source: 'paystack_verify', amountKobo: trx.amount, currency: trx.currency, providerTransactionId: String(trx.id), channel: trx.channel, paidAt: trx.paid_at ? new Date(trx.paid_at) : null,
      });
    } else if (['failed', 'abandoned', 'reversed'].includes(trx.status) && payment.status === 'INITIALIZED') {
      await prisma.payment.update({ where: { id: payment.id }, data: { status: trx.status === 'abandoned' ? 'ABANDONED' : 'FAILED', failureReason: trx.gateway_response?.slice(0, 500) ?? null } });
      if (trx.status === 'failed' && order.paymentStatus === 'UNPAID') await prisma.order.update({ where: { id: order.id }, data: { paymentStatus: 'FAILED' } });
    }
  }
  res.json({ order: await reload(order.id) });
});

ordersRouter.post('/orders/:orderNumber/transfer-sent', rateLimit({ name: 'transfer-sent', max: 10, windowSeconds: 600 }), async (req, res) => {
  const input = parse(transferSentSchema, req.body);
  const order = await accessibleOrder(req);
  const dto = await serializeOrder(order);
  if (!dto.can.reportTransfer) throw conflict('This order isn’t waiting for a bank transfer.');
  const payment = order.payments.find((p) => p.method === 'BANK_TRANSFER' && ['INITIALIZED', 'FAILED'].includes(p.status));
  if (!payment) throw conflict('This order isn’t waiting for a bank transfer.');
  await prisma.$transaction([
    prisma.payment.update({ where: { id: payment.id }, data: { status: 'PENDING_VERIFICATION', payerName: input.payerName, failureReason: input.note ? `Customer note: ${input.note}` : null } }),
    prisma.order.update({ where: { id: order.id }, data: { paymentStatus: 'AWAITING_VERIFICATION' } }),
    prisma.orderStatusHistory.create({ data: { orderId: order.id, status: order.status, note: `Customer reported a bank transfer from “${input.payerName}”` } }),
  ]);
  await sendOrderEmail(order, 'transfer_received');
  await notifyStaff('transfer_reported', `Transfer to verify: ${order.orderNumber}`, `${order.customerName} says they paid ₦${Number(order.grandTotal).toLocaleString('en-NG')} from “${input.payerName}”.`, adminOrderLink(order.id));
  res.json({ order: await reload(order.id) });
});

/** Unpaid orders are cancelled straight away; paid ones become a cancellation request for staff. */
ordersRouter.post('/orders/:orderNumber/cancel', rateLimit({ name: 'order-cancel', max: 10, windowSeconds: 600 }), async (req, res) => {
  const { reason } = parse(cancelOrderSchema, req.body);
  const order = await accessibleOrder(req);
  const dto = await serializeOrder(order);
  if (dto.can.cancel) {
    await cancelOrder(order.id, { reason: reason ? `Cancelled by customer: ${reason}` : 'Cancelled by customer', actorId: null, restock: true, notify: true });
  } else if (dto.can.requestCancel) {
    await prisma.order.update({ where: { id: order.id }, data: { cancelRequestedAt: new Date(), cancelReason: reason?.slice(0, 500) ?? null } });
    await prisma.orderStatusHistory.create({ data: { orderId: order.id, status: order.status, note: `Customer asked to cancel${reason ? `: ${reason}` : ''}` } });
    await notifyStaff('cancel_requested', `Cancellation requested: ${order.orderNumber}`, reason || 'No reason given.', adminOrderLink(order.id));
  } else {
    throw conflict('This order can no longer be cancelled online. Please contact us.');
  }
  res.json({ order: await reload(order.id) });
});

/** Printable HTML invoice (issued once payment is confirmed). */
ordersRouter.get('/orders/:orderNumber/invoice', async (req, res) => {
  const order = await accessibleOrder(req);
  const inv = await prisma.invoice.findUnique({ where: { orderId: order.id } });
  if (!inv) throw notFound('The invoice is issued once payment is confirmed.');
  res.type('html').set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src https: data:").send(invoiceHtml(order, inv));
});

const money = (v: Prisma.Decimal | string) => `₦${Number(v.toString()).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function invoiceHtml(o: Awaited<ReturnType<typeof accessibleOrder>>, inv: { invoiceNumber: string; issuedAt: Date; sellerSnapshot: Prisma.JsonValue }) {
  const seller = (inv.sellerSnapshot ?? {}) as Record<string, string>;
  const e = (s: string | null | undefined) => escapeHtml(s ?? '');
  const addr = (o.shippingAddress ?? {}) as Record<string, string | null>;
  const billTo = [o.customerName, o.email, o.phone, addr.kind === 'delivery' ? [addr.line1, addr.line2, addr.city, addr.state].filter(Boolean).join(', ') : null].filter(Boolean);
  const rows = o.items.map((i) => `<tr><td>${e(i.title)}${i.variantName ? `<br><small>${e(i.variantName)}</small>` : ''}<br><small>SKU ${e(i.sku)}</small></td><td class="n">${i.quantity}</td><td class="n">${money(i.unitPrice)}</td><td class="n">${money(i.lineTotal)}</td></tr>`).join('');
  const paid = o.payments.find((p) => p.status === 'SUCCESS');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Invoice ${e(inv.invoiceNumber)}</title>
<style>body{font:14px/1.5 Arial,Helvetica,sans-serif;color:#0f172a;max-width:800px;margin:24px auto;padding:0 16px}h1{font-size:22px;margin:0}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{padding:8px;border-bottom:1px solid #e2e8f0;text-align:left;vertical-align:top}.n{text-align:right;white-space:nowrap}.grid{display:flex;flex-wrap:wrap;justify-content:space-between;gap:16px;margin-top:20px}small{color:#64748b}.tot td{border:0;padding:4px 8px}.big td{font-weight:700;font-size:16px}@media print{.noprint{display:none}}</style></head><body>
<p class="noprint"><small>To save or print: use your browser’s Print (Ctrl+P / ⌘P) and choose “Save as PDF”.</small></p>
<div class="grid"><div>${seller.logoUrl ? `<img src="${e(seller.logoUrl)}" alt="" height="40"><br>` : ''}<strong>${e(seller.name)}</strong><br>${[seller.address, seller.email, seller.phone].filter(Boolean).map(e).join('<br>')}</div>
<div style="text-align:right"><h1>Invoice</h1>${e(inv.invoiceNumber)}<br>Issued ${inv.issuedAt.toLocaleDateString('en-NG', { dateStyle: 'medium', timeZone: 'Africa/Lagos' })}<br>Order ${e(o.orderNumber)}</div></div>
<div class="grid"><div><strong>Bill to</strong><br>${billTo.map((x) => e(x)).join('<br>')}</div>
<div style="text-align:right"><strong>Payment</strong><br>${o.paymentMethod === 'PAYSTACK' ? 'Paystack' : 'Bank transfer'}${paid ? `<br>Paid ${paid.paidAt?.toLocaleDateString('en-NG', { dateStyle: 'medium', timeZone: 'Africa/Lagos' }) ?? ''}<br><small>Ref ${e(paid.reference)}</small>` : ''}${paid?.isTestMode ? '<br><strong>TEST MODE — no real payment</strong>' : ''}</div></div>
<table><thead><tr><th>Item</th><th class="n">Qty</th><th class="n">Unit price</th><th class="n">Amount</th></tr></thead><tbody>${rows}</tbody></table>
<table class="tot"><tr><td class="n" style="width:80%">Subtotal</td><td class="n">${money(o.subtotal)}</td></tr>
${Number(o.discountTotal) > 0 ? `<tr><td class="n">Discount${o.couponCode ? ` (${e(o.couponCode)})` : ''}</td><td class="n">−${money(o.discountTotal)}</td></tr>` : ''}
${o.deliveryMethod !== 'DIGITAL' ? `<tr><td class="n">${o.deliveryMethod === 'PICKUP' ? 'Pickup' : 'Delivery'}</td><td class="n">${money(o.shippingTotal)}</td></tr>` : ''}
<tr class="big"><td class="n">Total</td><td class="n">${money(o.grandTotal)}</td></tr></table>
</body></html>`;
}

// ── Paystack webhook (mounted before JSON parsing and CSRF; see app.ts) ──

export const webhooksRouter = Router();

webhooksRouter.post('/webhooks/paystack', express.raw({ type: '*/*', limit: '256kb' }), async (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
  if (!validWebhookSignature(raw, req.get('x-paystack-signature'))) {
    logger.warn({ ip: req.ip }, 'paystack webhook with invalid signature rejected');
    res.status(401).json({ ok: false });
    return;
  }
  let event: { event?: string; data?: Record<string, unknown> };
  try {
    event = JSON.parse(raw.toString('utf8')) as typeof event;
  } catch {
    res.status(400).json({ ok: false });
    return;
  }
  const data = event.data ?? {};
  const reference = typeof data.reference === 'string' ? data.reference : null;
  const type = String(event.event ?? 'unknown').slice(0, 100);
  const eventKey = `paystack:${type}:${String(data.id ?? reference ?? '').slice(0, 120)}`;
  const payment = reference ? await prisma.payment.findUnique({ where: { reference } }) : null;

  let record = await prisma.paymentEvent.findUnique({ where: { eventKey } });
  if (record?.processedAt) {
    res.json({ ok: true, duplicate: true });
    return;
  }
  if (!record) {
    try {
      record = await prisma.paymentEvent.create({ data: { paymentId: payment?.id ?? null, provider: 'paystack', eventType: type, eventKey, payload: event as Prisma.InputJsonValue, signatureValid: true } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        res.json({ ok: true, duplicate: true });
        return;
      }
      throw err;
    }
  }

  try {
    if (type === 'charge.success' && payment) {
      await confirmPayment(payment.id, {
        source: 'paystack_webhook',
        amountKobo: Number(data.amount),
        currency: typeof data.currency === 'string' ? data.currency : undefined,
        providerTransactionId: data.id !== undefined ? String(data.id) : null,
        channel: typeof data.channel === 'string' ? data.channel : null,
        paidAt: typeof data.paid_at === 'string' ? new Date(data.paid_at) : null,
      });
    }
    await prisma.paymentEvent.update({ where: { id: record.id }, data: { processedAt: new Date(), error: payment || type !== 'charge.success' ? null : 'No matching payment reference' } });
    res.json({ ok: true });
  } catch (err) {
    logger.error({ err, eventKey }, 'paystack webhook processing failed');
    await prisma.paymentEvent.update({ where: { id: record.id }, data: { error: (err instanceof Error ? err.message : 'failed').slice(0, 500) } }).catch(() => undefined);
    res.status(500).json({ ok: false }); // Paystack retries; the event is processed on retry.
  }
});
