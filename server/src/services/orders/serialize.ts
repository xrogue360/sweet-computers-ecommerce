import type { Prisma } from '@prisma/client';
import type { AdminOrderDTO, OrderDTO } from '@shared/orders';
import { paystackMode } from '../../config/env';
import { getPublicSettings } from '../settings';
import { orderAccessToken } from './access';

export const orderInclude = {
  items: { orderBy: { id: 'asc' }, include: { product: { select: { slug: true } } } },
  payments: { orderBy: { createdAt: 'desc' } },
  statusHistory: { orderBy: { createdAt: 'asc' } },
  shipments: { orderBy: { createdAt: 'asc' } },
  invoice: { select: { invoiceNumber: true } },
} satisfies Prisma.OrderInclude;

export type FullOrder = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export async function serializeOrder(o: FullOrder): Promise<OrderDTO> {
  const addr = (o.shippingAddress ?? null) as Record<string, string | null> | null;
  const isPickup = addr?.kind === 'pickup';
  const unpaid = o.status === 'PENDING_PAYMENT' && (o.paymentStatus === 'UNPAID' || o.paymentStatus === 'FAILED');
  const bank = (await getPublicSettings())['bank.transfer'];
  const mode = paystackMode();
  return {
    id: o.id,
    orderNumber: o.orderNumber,
    accessToken: orderAccessToken(o.orderNumber),
    status: o.status,
    paymentStatus: o.paymentStatus,
    paymentMethod: o.paymentMethod,
    deliveryMethod: o.deliveryMethod,
    customerName: o.customerName,
    email: o.email,
    phone: o.phone,
    shippingAddress: addr && !isPickup ? addr : null,
    pickupLocation: isPickup && addr
      ? { name: addr.name ?? '', address: addr.address ?? '', city: addr.city ?? '', state: addr.state ?? '', phone: addr.phone ?? null, openingHours: addr.openingHours ?? null }
      : null,
    deliveryInstructions: o.deliveryInstructions,
    items: o.items.map((i) => ({
      id: i.id,
      productId: i.productId,
      slug: i.product?.slug ?? null,
      sku: i.sku,
      title: i.title,
      variantName: i.variantName,
      imageUrl: i.imageUrl,
      productType: i.productType,
      unitPrice: i.unitPrice.toFixed(2),
      quantity: i.quantity,
      lineTotal: i.lineTotal.toFixed(2),
    })),
    totals: {
      subtotal: o.subtotal.toFixed(2),
      discount: o.discountTotal.toFixed(2),
      shipping: o.shippingTotal.toFixed(2),
      tax: o.taxTotal.toFixed(2),
      total: o.grandTotal.toFixed(2),
    },
    couponCode: o.couponCode,
    placedAt: o.placedAt.toISOString(),
    reservationExpiresAt: iso(o.reservationExpiresAt),
    cancelRequestedAt: iso(o.cancelRequestedAt),
    payments: o.payments.map((p) => ({
      id: p.id,
      method: p.method,
      status: p.status,
      amount: p.amount.toFixed(2),
      reference: p.reference,
      channel: p.channel,
      isTestMode: p.isTestMode,
      payerName: p.payerName,
      paidAt: iso(p.paidAt),
      failureReason: p.failureReason,
      createdAt: p.createdAt.toISOString(),
    })),
    history: o.statusHistory.map((h) => ({ status: h.status, note: h.note, createdAt: h.createdAt.toISOString() })),
    shipments: o.shipments.map((s) => ({
      carrier: s.carrier, trackingReference: s.trackingReference, trackingUrl: s.trackingUrl, status: s.status, shippedAt: iso(s.shippedAt), deliveredAt: iso(s.deliveredAt),
    })),
    invoiceNumber: o.invoice?.invoiceNumber ?? null,
    can: {
      pay: unpaid && o.paymentMethod === 'PAYSTACK' && mode !== 'unconfigured',
      reportTransfer: unpaid && o.paymentMethod === 'BANK_TRANSFER',
      cancel: unpaid,
      requestCancel: o.paymentStatus === 'PAID' && ['PAYMENT_CONFIRMED', 'PROCESSING'].includes(o.status) && !o.cancelRequestedAt,
    },
    bankTransfer: o.paymentMethod === 'BANK_TRANSFER' && bank.accountNumber
      ? { bankName: bank.bankName, accountName: bank.accountName, accountNumber: bank.accountNumber, instructions: bank.instructions }
      : null,
    paystackMode: mode,
  };
}

export async function serializeAdminOrder(o: FullOrder, actors: Map<string, string>): Promise<AdminOrderDTO> {
  return {
    ...(await serializeOrder(o)),
    userId: o.userId,
    notes: o.notes,
    cancelReason: o.cancelReason,
    stockCommittedAt: iso(o.stockCommittedAt),
    staffHistory: o.statusHistory.map((h) => ({ status: h.status, note: h.note, createdAt: h.createdAt.toISOString(), actor: h.actorId ? actors.get(h.actorId) ?? 'Staff' : null })),
  };
}
