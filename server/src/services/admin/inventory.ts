import type { InventoryTxnType, Prisma } from '@prisma/client';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { badRequest, conflict, notFound } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { getBrand, sendEmail } from '../email/mailer';
import { escapeHtml } from '../email/templates';

type Tx = Prisma.TransactionClient;

export interface AdjustInput {
  inventoryId: string;
  mode: 'set' | 'delta';
  quantity: number;
  reason: string;
  actorId: string | null;
  expectedVersion?: number;
  lowStockThreshold?: number;
  type?: InventoryTxnType;
}

/**
 * Concurrency-safe stock adjustment. The row is updated only if its `version` is unchanged
 * (optimistic locking), so two admins — or an admin and a checkout — can never silently
 * overwrite each other. Every change writes an InventoryTransaction (audit history).
 * On-hand can never drop below what is reserved for unpaid orders.
 */
export async function adjustInventory(tx: Tx, input: AdjustInput) {
  const inv = await tx.inventory.findUnique({ where: { id: input.inventoryId } });
  if (!inv) throw notFound('Inventory record not found.');
  if (input.expectedVersion !== undefined && input.expectedVersion !== inv.version) {
    throw conflict('Stock for this item changed while you were editing. Reload and try again.');
  }
  const onHand = input.mode === 'set' ? input.quantity : inv.onHand + input.quantity;
  if (onHand < 0) throw badRequest('Stock can’t go below zero.', { quantity: ['Stock can’t go below zero.'] });
  if (onHand < inv.reserved) {
    throw badRequest(`${inv.reserved} unit(s) are reserved for unpaid orders, so stock can’t go below ${inv.reserved}.`, {
      quantity: [`Minimum is ${inv.reserved} (reserved)`],
    });
  }
  const threshold = input.lowStockThreshold ?? inv.lowStockThreshold;
  const { count } = await tx.inventory.updateMany({
    where: { id: inv.id, version: inv.version },
    data: { onHand, lowStockThreshold: threshold, version: { increment: 1 } },
  });
  if (count !== 1) throw conflict('Stock for this item changed at the same time. Please try again.');

  const change = onHand - inv.onHand;
  if (change !== 0) {
    await tx.inventoryTransaction.create({
      data: {
        inventoryId: inv.id,
        type: input.type ?? (change > 0 ? 'RESTOCK' : 'ADJUSTMENT'),
        quantityChange: change,
        onHandAfter: onHand,
        reservedAfter: inv.reserved,
        reason: input.reason.slice(0, 255),
        actorId: input.actorId,
      },
    });
  }
  const before = inv.onHand - inv.reserved;
  const after = onHand - inv.reserved;
  return { inventoryId: inv.id, onHand, reserved: inv.reserved, available: after, crossedLow: inv.trackInventory && before > threshold && after <= threshold, threshold };
}

/** Low-stock alert: staff notification + email to ADMIN_ALERT_EMAIL (if configured). Never throws. */
export async function lowStockAlert(inventoryId: string) {
  try {
    const inv = await prisma.inventory.findUnique({
      where: { id: inventoryId },
      include: { product: { select: { title: true, sku: true } }, variant: { select: { name: true, sku: true, product: { select: { title: true } } } } },
    });
    if (!inv) return;
    const title = inv.variant ? `${inv.variant.product.title} — ${inv.variant.name}` : inv.product?.title ?? 'Item';
    const sku = inv.variant?.sku ?? inv.product?.sku ?? '';
    const available = inv.onHand - inv.reserved;
    await prisma.notification.create({
      data: { audience: 'staff', type: 'low_stock', title: `Low stock: ${title}`, body: `${sku} — ${available} available (threshold ${inv.lowStockThreshold}).`, link: '/admin/inventory?filter=low' },
    });
    if (env.ADMIN_ALERT_EMAIL) {
      const brand = await getBrand();
      await sendEmail(env.ADMIN_ALERT_EMAIL, 'admin_low_stock', {
        subject: `Low stock: ${title} (${available} left)`,
        html: `<p><strong>${escapeHtml(title)}</strong> (${escapeHtml(sku)}) has ${available} available — at or below the threshold of ${inv.lowStockThreshold}.</p><p><a href="${escapeHtml(brand.appUrl)}/admin/inventory?filter=low">Open inventory</a></p>`,
        text: `${title} (${sku}) has ${available} available — threshold ${inv.lowStockThreshold}.\n${brand.appUrl}/admin/inventory?filter=low`,
      });
    }
  } catch (err) {
    logger.warn({ err, inventoryId }, 'low stock alert failed');
  }
}
