import crypto from 'node:crypto';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { getBrand, sendEmail } from './email/mailer';
import { basicEmail } from './email/templates';

/** Staff notification (admin bell) + optional email to ADMIN_ALERT_EMAIL. Never throws. */
export async function notifyStaff(type: string, title: string, body: string, link: string) {
  try {
    await prisma.notification.create({ data: { audience: 'staff', type, title: title.slice(0, 191), body: body.slice(0, 1000), link } });
    if (env.ADMIN_ALERT_EMAIL) {
      const brand = await getBrand();
      await sendEmail(env.ADMIN_ALERT_EMAIL, `admin_${type}`, basicEmail(brand, { subject: title, heading: title, paragraphs: [body], cta: { label: 'Open admin', url: `${env.APP_URL}${link}` } }));
    }
  } catch (err) {
    logger.warn({ err, type }, 'staff notification failed');
  }
}

/** True when the user has a paid order containing the product (verified purchase). */
export async function hasPurchased(userId: string, productId: string) {
  const n = await prisma.orderItem.count({
    where: { productId, order: { userId, paymentStatus: { in: ['PAID', 'PARTIALLY_REFUNDED'] } } },
  });
  return n > 0;
}

export function ticketNumber() {
  const d = new Date();
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  return `ST-${ymd}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

/** Signed unsubscribe token (no DB column needed): HMAC of the email with SESSION_SECRET. */
export function newsletterToken(email: string) {
  return crypto.createHmac('sha256', env.SESSION_SECRET).update(`newsletter:${email.toLowerCase()}`).digest('base64url').slice(0, 32);
}
export function newsletterUnsubscribeUrl(email: string) {
  return `${env.APP_URL}/newsletter/unsubscribe?email=${encodeURIComponent(email)}&token=${newsletterToken(email)}`;
}

/**
 * Back-in-stock: when an item becomes available again, email everyone waiting for it once.
 * Called after stock adjustments (and, in Phase 4, after cancellation restocks). Never throws.
 */
export async function notifyBackInStock(inventoryId: string) {
  try {
    const inv = await prisma.inventory.findUnique({
      where: { id: inventoryId },
      include: { product: { select: { id: true, title: true, slug: true, isPublished: true } }, variant: { select: { id: true, name: true, product: { select: { id: true, title: true, slug: true, isPublished: true } } } } },
    });
    if (!inv || inv.onHand - inv.reserved <= 0) return;
    const product = inv.variant?.product ?? inv.product;
    if (!product?.isPublished) return;
    const alerts = await prisma.backInStockAlert.findMany({
      where: { productId: product.id, notifiedAt: null, ...(inv.variant ? { OR: [{ variantId: inv.variant.id }, { variantId: null }] } : {}) },
      take: 500,
    });
    if (!alerts.length) return;
    const brand = await getBrand();
    const name = inv.variant ? `${product.title} — ${inv.variant.name}` : product.title;
    const url = `${env.APP_URL}/product/${product.slug}`;
    for (const a of alerts) {
      await sendEmail(a.email, 'back_in_stock', basicEmail(brand, {
        subject: `Back in stock: ${name}`,
        heading: 'It’s back in stock',
        paragraphs: [`Good news — ${name} is available again. Stock is limited, so order soon if you still want it.`],
        cta: { label: 'View product', url },
      }));
      await prisma.backInStockAlert.update({ where: { id: a.id }, data: { notifiedAt: new Date() } });
    }
  } catch (err) {
    logger.warn({ err, inventoryId }, 'back-in-stock notification failed');
  }
}
