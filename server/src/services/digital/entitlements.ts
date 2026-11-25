import { prisma } from '../../lib/prisma';
import { logger } from '../../lib/logger';
import { providerFor } from './providers';

/**
 * Creates and issues digital entitlements for a PAID order. Idempotent: safe to call again
 * (e.g. from a repeated payment webhook) — existing entitlements are never duplicated, and
 * nothing is issued unless the order's payment status is PAID.
 */
export async function issueEntitlements(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: { where: { productType: 'DIGITAL' }, include: { product: { select: { licenseProvider: true } }, entitlements: true } } },
  });
  if (!order || order.paymentStatus !== 'PAID') return { issued: 0, pending: 0, skipped: true };
  let issued = 0;
  let pending = 0;
  for (const item of order.items) {
    const missing = item.quantity - item.entitlements.length;
    for (let i = 0; i < missing; i++) {
      await prisma.digitalEntitlement.create({ data: { orderItemId: item.id, userId: order.userId, provider: item.product?.licenseProvider ?? 'manual' } });
    }
    const open = await prisma.digitalEntitlement.findMany({ where: { orderItemId: item.id, status: 'PENDING' } });
    const provider = providerFor(item.product?.licenseProvider);
    for (const ent of open) {
      try {
        const r = await provider.issue({
          entitlementId: ent.id, productSku: item.sku, quantity: 1,
          customer: { email: order.email, name: order.customerName }, orderNumber: order.orderNumber,
        });
        if (r.status === 'issued') {
          await prisma.digitalEntitlement.update({
            where: { id: ent.id },
            data: { status: 'ISSUED', licenseKey: r.licenseKey, downloadUrl: r.downloadUrl, externalRef: r.externalRef, issuedAt: new Date() },
          });
          issued++;
        } else pending++;
      } catch (err) {
        pending++;
        logger.error({ err, entitlementId: ent.id }, 'licence provider failed');
      }
    }
  }
  return { issued, pending, skipped: false };
}
