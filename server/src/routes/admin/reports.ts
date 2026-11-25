import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { badRequest } from '../../lib/errors';
import { parse } from '../../middleware/validate';
import { requirePermission } from '../../auth/middleware';
import { audit } from '../../services/audit';
import { toCsv } from '../../services/admin/csv';

/**
 * Business reports from live data, viewable as JSON or downloadable as CSV (?format=csv).
 * Order-based reports count PAID (and partially refunded) orders only.
 */
export const adminReportsRouter = Router();

const REPORTS = ['sales', 'products', 'inventory', 'customers', 'coupons', 'reviews'] as const;
type Report = { columns: string[]; rows: (string | number | null)[][]; note?: string };

const dec = (v: Prisma.Decimal | number | bigint | null | undefined) => (v === null || v === undefined ? '0.00' : new Prisma.Decimal(v.toString()).toFixed(2));

async function build(type: (typeof REPORTS)[number], from: Date, to: Date): Promise<Report> {
  switch (type) {
    case 'sales': {
      const rows = await prisma.$queryRaw<{ day: string; orders: bigint; subtotal: Prisma.Decimal; discount: Prisma.Decimal; shipping: Prisma.Decimal; total: Prisma.Decimal }[]>`
        SELECT DATE_FORMAT(placedAt, '%Y-%m-%d') AS day, COUNT(*) AS orders, SUM(subtotal) AS subtotal, SUM(discountTotal) AS discount,
               SUM(shippingTotal) AS shipping, SUM(grandTotal) AS total
        FROM orders WHERE paymentStatus IN ('PAID','PARTIALLY_REFUNDED') AND placedAt BETWEEN ${from} AND ${to}
        GROUP BY day ORDER BY day`;
      return {
        columns: ['Date', 'Orders', 'Subtotal (₦)', 'Discounts (₦)', 'Delivery (₦)', 'Total (₦)'],
        rows: rows.map((r) => [r.day, Number(r.orders), dec(r.subtotal), dec(r.discount), dec(r.shipping), dec(r.total)]),
        note: 'Paid orders only, grouped by order date (UTC).',
      };
    }
    case 'products': {
      const rows = await prisma.$queryRaw<{ sku: string; title: string; qty: bigint; revenue: Prisma.Decimal; cost: Prisma.Decimal | null }[]>`
        SELECT oi.sku, MAX(oi.title) AS title, SUM(oi.quantity) AS qty, SUM(oi.lineTotal) AS revenue,
               SUM(oi.quantity * COALESCE(v.costPrice, p.costPrice)) AS cost
        FROM order_items oi JOIN orders o ON o.id = oi.orderId
        LEFT JOIN products p ON p.id = oi.productId LEFT JOIN product_variants v ON v.id = oi.variantId
        WHERE o.paymentStatus IN ('PAID','PARTIALLY_REFUNDED') AND o.placedAt BETWEEN ${from} AND ${to}
        GROUP BY oi.sku ORDER BY qty DESC LIMIT 500`;
      return {
        columns: ['SKU', 'Product', 'Units sold', 'Revenue (₦)', 'Cost (₦, current cost price)', 'Gross margin (₦)'],
        rows: rows.map((r) => [r.sku, r.title, Number(r.qty), dec(r.revenue), r.cost === null ? '' : dec(r.cost), r.cost === null ? '' : dec(new Prisma.Decimal(r.revenue).minus(r.cost))]),
        note: 'Margin uses the cost price currently on file; blank where no cost price is set.',
      };
    }
    case 'inventory': {
      const rows = await prisma.$queryRaw<{ sku: string; title: string; onHand: number; reserved: number; cost: Prisma.Decimal | null; price: Prisma.Decimal }[]>`
        SELECT COALESCE(v.sku, p.sku) AS sku, COALESCE(CONCAT(vp.title, ' — ', v.name), p.title) AS title, i.onHand, i.reserved,
               COALESCE(v.costPrice, p.costPrice) AS cost, COALESCE(v.regularPrice, p.regularPrice) AS price
        FROM inventory i LEFT JOIN products p ON p.id = i.productId LEFT JOIN product_variants v ON v.id = i.variantId
        LEFT JOIN products vp ON vp.id = v.productId
        WHERE i.trackInventory = true AND (p.id IS NULL OR p.hasVariants = false)
        ORDER BY title`;
      return {
        columns: ['SKU', 'Item', 'On hand', 'Reserved', 'Unit cost (₦)', 'Stock value at cost (₦)', 'Stock value at regular price (₦)'],
        rows: rows.map((r) => [r.sku, r.title, r.onHand, r.reserved, r.cost === null ? '' : dec(r.cost), r.cost === null ? '' : dec(new Prisma.Decimal(r.cost).times(r.onHand)), dec(new Prisma.Decimal(r.price).times(r.onHand))]),
        note: 'Current snapshot (date range not applied). Cost value is blank where no cost price is set.',
      };
    }
    case 'customers': {
      const rows = await prisma.$queryRaw<{ day: string; signups: bigint }[]>`
        SELECT DATE_FORMAT(createdAt, '%Y-%m-%d') AS day, COUNT(*) AS signups FROM users
        WHERE roleId IS NULL AND createdAt BETWEEN ${from} AND ${to} GROUP BY day ORDER BY day`;
      return { columns: ['Date', 'New customer accounts'], rows: rows.map((r) => [r.day, Number(r.signups)]) };
    }
    case 'coupons': {
      const rows = await prisma.$queryRaw<{ code: string; uses: bigint; discount: Prisma.Decimal | null }[]>`
        SELECT c.code, COUNT(cr.id) AS uses, SUM(cr.amount) AS discount FROM coupons c
        LEFT JOIN coupon_redemptions cr ON cr.couponId = c.id AND cr.createdAt BETWEEN ${from} AND ${to}
        GROUP BY c.code ORDER BY uses DESC`;
      return { columns: ['Coupon', 'Uses', 'Discount given (₦)'], rows: rows.map((r) => [r.code, Number(r.uses), dec(r.discount)]) };
    }
    case 'reviews': {
      const rows = await prisma.$queryRaw<{ title: string; approved: bigint; pending: bigint; rejected: bigint; avg: Prisma.Decimal | null }[]>`
        SELECT p.title, SUM(r.status = 'APPROVED') AS approved, SUM(r.status = 'PENDING') AS pending, SUM(r.status = 'REJECTED') AS rejected,
               AVG(CASE WHEN r.status = 'APPROVED' THEN r.rating END) AS avg
        FROM reviews r JOIN products p ON p.id = r.productId
        WHERE r.createdAt BETWEEN ${from} AND ${to} GROUP BY p.id, p.title ORDER BY approved DESC`;
      return {
        columns: ['Product', 'Approved', 'Pending', 'Rejected', 'Average rating (approved)'],
        rows: rows.map((r) => [r.title, Number(r.approved), Number(r.pending), Number(r.rejected), r.avg === null ? '' : new Prisma.Decimal(r.avg).toFixed(2)]),
      };
    }
  }
}

adminReportsRouter.get('/reports/:type', requirePermission('dashboard.view'), async (req, res) => {
  const { type } = parse(z.object({ type: z.enum(REPORTS) }), req.params);
  const q = parse(z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional(), format: z.enum(['json', 'csv']).default('json') }), req.query);
  const to = q.to ?? new Date();
  const from = q.from ?? new Date(to.getTime() - 29 * 86_400_000);
  from.setUTCHours(0, 0, 0, 0);
  to.setUTCHours(23, 59, 59, 999);
  if (from > to) throw badRequest('“From” must be before “To”.');
  if ((type === 'products' || type === 'inventory') && !req.user!.permissions.includes('products.read')) {
    throw badRequest('This report includes cost prices and needs product access.');
  }
  const report = await build(type, from, to);
  if (q.format === 'csv') {
    await audit(req, 'report.export', { metadata: { type, from: from.toISOString(), to: to.toISOString(), rows: report.rows.length } });
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="${type}-report-${from.toISOString().slice(0, 10)}-to-${to.toISOString().slice(0, 10)}.csv"`);
    return res.send(toCsv([report.columns, ...report.rows]));
  }
  res.json({ type, range: { from, to }, ...report });
});
