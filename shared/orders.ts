import { z } from 'zod';
import { checkoutQuoteSchema } from './cart';

export const PAYMENT_METHODS = ['PAYSTACK', 'BANK_TRANSFER'] as const;
export type PaymentMethodKey = (typeof PAYMENT_METHODS)[number];

export const ORDER_STATUSES = [
  'PENDING_PAYMENT', 'PAYMENT_CONFIRMED', 'PROCESSING', 'PACKED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'RETURNED', 'REFUNDED',
] as const;
export type OrderStatusKey = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = ['UNPAID', 'AWAITING_VERIFICATION', 'PAID', 'FAILED', 'PARTIALLY_REFUNDED', 'REFUNDED'] as const;
export type PaymentStatusKey = (typeof PAYMENT_STATUSES)[number];

/** Customer-facing wording for each order status. */
export const ORDER_STATUS_LABEL: Record<OrderStatusKey, string> = {
  PENDING_PAYMENT: 'Awaiting payment',
  PAYMENT_CONFIRMED: 'Payment confirmed',
  PROCESSING: 'Processing',
  PACKED: 'Packed',
  SHIPPED: 'Shipped',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
  RETURNED: 'Returned',
  REFUNDED: 'Refunded',
};

export const PAYMENT_STATUS_LABEL: Record<PaymentStatusKey, string> = {
  UNPAID: 'Unpaid',
  AWAITING_VERIFICATION: 'Transfer being verified',
  PAID: 'Paid',
  FAILED: 'Payment failed',
  PARTIALLY_REFUNDED: 'Partially refunded',
  REFUNDED: 'Refunded',
};

/** Fulfilment steps staff move an order through after payment (in order). */
export const FULFILMENT_FLOW = ['PROCESSING', 'PACKED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;

// ── Requests ──

export const placeOrderSchema = checkoutQuoteSchema.and(z.object({ paymentMethod: z.enum(PAYMENT_METHODS, { message: 'Choose a payment method' }) }));
export type PlaceOrderInput = z.input<typeof placeOrderSchema>;

export const transferSentSchema = z.object({
  payerName: z.string().trim().min(2, 'Enter the name on the account you paid from').max(200),
  note: z.string().trim().max(500).optional(),
});

export const cancelOrderSchema = z.object({ reason: z.string().trim().max(500).optional() });

export const verifyPaymentSchema = z.object({ reference: z.string().trim().min(6).max(100) });

// Admin
export const adminStatusSchema = z.object({
  status: z.enum(FULFILMENT_FLOW),
  note: z.string().trim().max(500).optional(),
  trackingReference: z.string().trim().max(100).optional(),
  trackingUrl: z.string().trim().url('Enter a full link, starting with https://').max(500).optional().or(z.literal('')),
  carrier: z.string().trim().max(64).optional(),
  notifyCustomer: z.boolean().default(true),
});
export const adminCancelSchema = z.object({
  reason: z.string().trim().min(3, 'Give a short reason').max(500),
  restock: z.boolean().default(true),
});
export const adminRefundSchema = z.object({
  amount: z.coerce.number().positive('Enter the amount refunded'),
  note: z.string().trim().min(3, 'Say how the refund was made (e.g. “Refunded in the Paystack dashboard”)').max(500),
});
export const adminRejectTransferSchema = z.object({ reason: z.string().trim().min(3, 'Tell the customer why').max(500) });
export const adminNotesSchema = z.object({ notes: z.string().max(5000) });

// ── Responses ──

export interface OrderItemDTO {
  id: string;
  productId: string | null;
  slug: string | null;
  sku: string;
  title: string;
  variantName: string | null;
  imageUrl: string | null;
  productType: 'PHYSICAL' | 'DIGITAL';
  unitPrice: string;
  quantity: number;
  lineTotal: string;
}

export interface OrderPaymentDTO {
  id: string;
  method: PaymentMethodKey;
  status: 'INITIALIZED' | 'PENDING_VERIFICATION' | 'SUCCESS' | 'FAILED' | 'ABANDONED' | 'REVERSED' | 'REFUNDED';
  amount: string;
  reference: string;
  channel: string | null;
  isTestMode: boolean;
  payerName: string | null;
  paidAt: string | null;
  failureReason: string | null;
  createdAt: string;
}

export interface OrderDTO {
  id: string;
  orderNumber: string;
  /** Lets guests open their order page; present only for the order's owner. */
  accessToken: string;
  status: OrderStatusKey;
  paymentStatus: PaymentStatusKey;
  paymentMethod: PaymentMethodKey;
  deliveryMethod: 'DELIVERY' | 'PICKUP' | 'DIGITAL';
  customerName: string;
  email: string;
  phone: string;
  shippingAddress: Record<string, string | null> | null;
  pickupLocation: { name: string; address: string; city: string; state: string; phone: string | null; openingHours: string | null } | null;
  deliveryInstructions: string | null;
  items: OrderItemDTO[];
  totals: { subtotal: string; discount: string; shipping: string; tax: string; total: string };
  couponCode: string | null;
  placedAt: string;
  reservationExpiresAt: string | null;
  cancelRequestedAt: string | null;
  payments: OrderPaymentDTO[];
  history: { status: OrderStatusKey; note: string | null; createdAt: string }[];
  shipments: { carrier: string; trackingReference: string | null; trackingUrl: string | null; status: string; shippedAt: string | null; deliveredAt: string | null }[];
  invoiceNumber: string | null;
  /** What the customer can do right now. */
  can: { pay: boolean; reportTransfer: boolean; cancel: boolean; requestCancel: boolean };
  bankTransfer: { bankName: string; accountName: string; accountNumber: string; instructions: string } | null;
  paystackMode: 'live' | 'test' | 'unconfigured';
}

export interface PlaceOrderResult {
  orderNumber: string;
  accessToken: string;
  /** Paystack checkout page to send the customer to (Paystack orders only). */
  authorizationUrl: string | null;
  /** Set when the order was saved but Paystack couldn’t be reached; the customer can retry from the order page. */
  paymentError: string | null;
}

export interface AdminOrderRow {
  id: string;
  orderNumber: string;
  customerName: string;
  email: string;
  status: OrderStatusKey;
  paymentStatus: PaymentStatusKey;
  paymentMethod: PaymentMethodKey;
  deliveryMethod: 'DELIVERY' | 'PICKUP' | 'DIGITAL';
  grandTotal: string;
  itemCount: number;
  placedAt: string;
}

export interface AdminOrderDTO extends OrderDTO {
  userId: string | null;
  notes: string | null;
  cancelReason: string | null;
  stockCommittedAt: string | null;
  staffHistory: { status: OrderStatusKey; note: string | null; createdAt: string; actor: string | null }[];
}
