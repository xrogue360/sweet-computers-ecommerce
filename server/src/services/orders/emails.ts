import type { Order, OrderItem } from '@prisma/client';
import { logger } from '../../lib/logger';
import { getBrand, sendEmail } from '../email/mailer';
import { basicEmail } from '../email/templates';
import { getPublicSettings } from '../settings';
import { orderLink } from './access';

type OrderWithItems = Order & { items: OrderItem[] };

const naira = (v: { toString(): string }) => `₦${Number(v.toString()).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function summary(order: OrderWithItems): string {
  const lines = order.items.map((i) => `• ${i.title}${i.variantName ? ` (${i.variantName})` : ''} × ${i.quantity} — ${naira(i.lineTotal)}`);
  const totals = [
    `Subtotal: ${naira(order.subtotal)}`,
    Number(order.discountTotal) > 0 ? `Discount: −${naira(order.discountTotal)}` : null,
    order.deliveryMethod === 'DIGITAL' ? null : `${order.deliveryMethod === 'PICKUP' ? 'Pickup' : 'Delivery'}: ${Number(order.shippingTotal) > 0 ? naira(order.shippingTotal) : 'Free'}`,
    `Total: ${naira(order.grandTotal)}`,
  ].filter(Boolean);
  return [...lines, '', ...totals].join('\n');
}

export type OrderEmailKind =
  | 'transfer_instructions'
  | 'paid'
  | 'transfer_received'
  | 'transfer_rejected'
  | 'cancelled'
  | 'refunded'
  | 'PROCESSING' | 'PACKED' | 'SHIPPED' | 'OUT_FOR_DELIVERY' | 'DELIVERED';

/** Sends a customer email about their order. Never throws (email must not break order flows). */
export async function sendOrderEmail(order: OrderWithItems, kind: OrderEmailKind, extra: { reason?: string; tracking?: string | null; amount?: string } = {}) {
  try {
    const brand = await getBrand();
    const link = orderLink(order.orderNumber);
    const first = order.customerName.split(' ')[0] || order.customerName;
    const n = order.orderNumber;
    const pickup = order.deliveryMethod === 'PICKUP';
    let subject = '';
    let heading = '';
    let paragraphs: string[] = [];

    switch (kind) {
      case 'transfer_instructions': {
        const bank = (await getPublicSettings())['bank.transfer'];
        const due = order.reservationExpiresAt ? order.reservationExpiresAt.toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Lagos' }) : null;
        subject = `Order ${n}: bank transfer details`;
        heading = 'Thanks — please complete your bank transfer';
        paragraphs = [
          `Hi ${first}, we’ve received your order ${n}. To complete it, transfer ${naira(order.grandTotal)} to:`,
          `Bank: ${bank.bankName}\nAccount name: ${bank.accountName}\nAccount number: ${bank.accountNumber}\nReference: ${n}`,
          bank.instructions || '',
          due ? `We’ll hold your items until ${due}. After you’ve paid, tell us on your order page so our team can verify it.` : 'After you’ve paid, tell us on your order page so our team can verify it.',
          summary(order),
        ].filter(Boolean);
        break;
      }
      case 'paid':
        subject = `Order ${n} confirmed — payment received`;
        heading = 'Payment received — thank you!';
        paragraphs = [
          `Hi ${first}, we’ve received your payment of ${naira(order.grandTotal)} for order ${n}.`,
          order.deliveryMethod === 'DIGITAL'
            ? 'Your digital products are in your account under Downloads (licence keys appear there as soon as they’re issued).'
            : pickup ? 'We’ll email you when your order is ready for pickup.' : 'We’ll email you when it ships.',
          summary(order),
        ];
        break;
      case 'transfer_received':
        subject = `Order ${n}: we’re checking your transfer`;
        heading = 'We’re verifying your transfer';
        paragraphs = [`Hi ${first}, thanks for letting us know you’ve paid for order ${n}. Our team will confirm it with the bank and email you as soon as it’s verified.`];
        break;
      case 'transfer_rejected':
        subject = `Order ${n}: we couldn’t verify your transfer`;
        heading = 'We couldn’t verify your transfer yet';
        paragraphs = [
          `Hi ${first}, we couldn’t match a transfer to order ${n}.`,
          extra.reason ? `Our team said: ${extra.reason}` : '',
          'If you’ve paid, reply to this email or contact us with your payment receipt and we’ll sort it out.',
        ].filter(Boolean);
        break;
      case 'cancelled':
        subject = `Order ${n} has been cancelled`;
        heading = 'Your order was cancelled';
        paragraphs = [
          `Hi ${first}, order ${n} has been cancelled.`,
          extra.reason ? `Reason: ${extra.reason}` : '',
          order.paymentStatus === 'PAID' ? 'Your payment will be refunded — we’ll email you once the refund has been made.' : 'You haven’t been charged.',
        ].filter(Boolean);
        break;
      case 'refunded':
        subject = `Order ${n}: refund made`;
        heading = 'Your refund is on its way';
        paragraphs = [`Hi ${first}, we’ve refunded ${extra.amount ? naira(extra.amount) : 'your payment'} for order ${n}. Depending on your bank, it can take a few working days to appear.`];
        break;
      case 'PROCESSING':
        subject = `Order ${n} is being prepared`;
        heading = 'We’re preparing your order';
        paragraphs = [`Hi ${first}, we’ve started preparing order ${n}.`];
        break;
      case 'PACKED':
        subject = pickup ? `Order ${n} is ready for pickup` : `Order ${n} is packed`;
        heading = pickup ? 'Ready for pickup' : 'Your order is packed';
        paragraphs = [pickup ? `Hi ${first}, order ${n} is ready to collect. Please bring your order number (${n}) and a valid ID.` : `Hi ${first}, order ${n} is packed and will ship soon.`];
        break;
      case 'SHIPPED':
        subject = `Order ${n} has shipped`;
        heading = 'Your order is on its way';
        paragraphs = [`Hi ${first}, order ${n} has shipped.`, extra.tracking ? `Tracking: ${extra.tracking}` : ''].filter(Boolean);
        break;
      case 'OUT_FOR_DELIVERY':
        subject = `Order ${n} is out for delivery`;
        heading = 'Out for delivery today';
        paragraphs = [`Hi ${first}, order ${n} is out for delivery. Please keep your phone (${order.phone}) nearby.`];
        break;
      case 'DELIVERED':
        subject = pickup ? `Order ${n} collected` : `Order ${n} delivered`;
        heading = pickup ? 'Collected — enjoy!' : 'Delivered — enjoy!';
        paragraphs = [`Hi ${first}, order ${n} has been ${pickup ? 'collected' : 'delivered'}. We’d love to hear what you think — you can review your products from your account.`];
        break;
    }
    await sendEmail(order.email, `order_${kind.toLowerCase()}`, basicEmail(brand, { subject, heading, paragraphs, cta: { label: 'View your order', url: link } }));
  } catch (err) {
    logger.warn({ err, orderId: order.id, kind }, 'order email failed');
  }
}

export const adminOrderLink = (orderId: string) => `/admin/orders/${orderId}`;
