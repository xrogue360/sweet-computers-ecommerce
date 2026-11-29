import crypto from 'node:crypto';
import express, { Router, type NextFunction, type Request, type Response } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import {
  SETTINGS_SCHEMAS,
  customerUpdateSchema,
  deliveryZoneSchema,
  inventoryAdjustSchema,
  pickupSchema,
  staffCreateSchema,
  staffUpdateSchema,
  type DashboardDTO,
  type SettingsKey,
} from '@shared/admin';
import { ROLES } from '@shared/permissions';
import { SETTING_DEFAULTS } from '@shared/settings';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors';
import { parse } from '../../middleware/validate';
import { requirePermission } from '../../auth/middleware';
import { destroyAllSessions } from '../../auth/session';
import { hashPassword } from '../../auth/password';
import { issueAuthToken } from '../../auth/tokens';
import { randomToken } from '../../lib/crypto';
import { audit } from '../../services/audit';
import { emailConfigured, emailProvider, getBrand, sendEmail } from '../../services/email/mailer';
import { staffInviteEmail } from '../../services/email/templates';
import { invalidateSettingsCache } from '../../services/settings';
import { adjustInventory, lowStockAlert } from '../../services/admin/inventory';
import { notifyBackInStock } from '../../services/engage';
import { MAX_UPLOAD_BYTES, saveImage } from '../../services/media';

export const adminOpsRouter = Router();

const pageQ = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(5).max(100).default(25),
  q: z.string().trim().max(100).optional(),
});

// ───────────── Dashboard ─────────────

adminOpsRouter.get('/dashboard', requirePermission('dashboard.view'), async (req, res) => {
  const { from: fromQ, to: toQ } = parse(z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional() }), req.query);
  const to = toQ ?? new Date();
  const from = fromQ ?? new Date(to.getTime() - 29 * 86_400_000);
  from.setUTCHours(0, 0, 0, 0);
  to.setUTCHours(23, 59, 59, 999);
  if (from > to) throw badRequest('“From” must be before “To”.');
  if (to.getTime() - from.getTime() > 400 * 86_400_000) throw badRequest('Choose a range of at most 400 days.');

  const paidInRange: Prisma.OrderWhereInput = { paymentStatus: { in: ['PAID', 'PARTIALLY_REFUNDED'] }, placedAt: { gte: from, lte: to } };
  const [revenue, orders, pendingOrders, awaiting, customers, newCustomers, products, published, stockCounts, byDay, top, byCategory, payments, lowItems, byStatus] = await Promise.all([
    prisma.order.aggregate({ where: paidInRange, _sum: { grandTotal: true } }),
    prisma.order.count({ where: { placedAt: { gte: from, lte: to } } }),
    prisma.order.count({ where: { status: { in: ['PENDING_PAYMENT', 'PAYMENT_CONFIRMED', 'PROCESSING', 'PACKED'] } } }),
    prisma.order.count({ where: { paymentStatus: 'AWAITING_VERIFICATION' } }),
    prisma.user.count({ where: { roleId: null } }),
    prisma.user.count({ where: { roleId: null, createdAt: { gte: from, lte: to } } }),
    prisma.product.count(),
    prisma.product.count({ where: { isPublished: true } }),
    prisma.$queryRaw<{ low: bigint; out: bigint }[]>`
      SELECT
        SUM(CASE WHEN (onHand - reserved) > 0 AND (onHand - reserved) <= lowStockThreshold THEN 1 ELSE 0 END) AS low,
        SUM(CASE WHEN (onHand - reserved) <= 0 THEN 1 ELSE 0 END) AS \`out\`
      FROM inventory WHERE trackInventory = true`,
    prisma.$queryRaw<{ day: string; revenue: Prisma.Decimal | null; orders: bigint }[]>`
      SELECT DATE_FORMAT(placedAt, '%Y-%m-%d') AS day, SUM(grandTotal) AS revenue, COUNT(*) AS orders
      FROM orders WHERE paymentStatus IN ('PAID', 'PARTIALLY_REFUNDED') AND placedAt BETWEEN ${from} AND ${to}
      GROUP BY day ORDER BY day`,
    prisma.$queryRaw<{ productId: string | null; title: string; quantity: bigint; revenue: Prisma.Decimal }[]>`
      SELECT oi.productId, MAX(oi.title) AS title, SUM(oi.quantity) AS quantity, SUM(oi.lineTotal) AS revenue
      FROM order_items oi JOIN orders o ON o.id = oi.orderId
      WHERE o.paymentStatus IN ('PAID', 'PARTIALLY_REFUNDED') AND o.placedAt BETWEEN ${from} AND ${to}
      GROUP BY oi.productId ORDER BY quantity DESC LIMIT 10`,
    prisma.$queryRaw<{ category: string; revenue: Prisma.Decimal }[]>`
      SELECT COALESCE(c.name, 'Uncategorised') AS category, SUM(oi.lineTotal) AS revenue
      FROM order_items oi JOIN orders o ON o.id = oi.orderId
      LEFT JOIN product_categories pc ON pc.productId = oi.productId AND pc.isPrimary = true
      LEFT JOIN categories c ON c.id = pc.categoryId
      WHERE o.paymentStatus IN ('PAID', 'PARTIALLY_REFUNDED') AND o.placedAt BETWEEN ${from} AND ${to}
      GROUP BY category ORDER BY revenue DESC LIMIT 10`,
    prisma.payment.groupBy({ by: ['method'], where: { status: 'SUCCESS', paidAt: { gte: from, lte: to } }, _count: { _all: true }, _sum: { amount: true } }),
    prisma.$queryRaw<{ inventoryId: string; sku: string; title: string; available: bigint; threshold: number }[]>`
      SELECT i.id AS inventoryId, COALESCE(v.sku, p.sku) AS sku,
             COALESCE(CONCAT(vp.title, ' — ', v.name), p.title) AS title,
             (i.onHand - i.reserved) AS available, i.lowStockThreshold AS threshold
      FROM inventory i
      LEFT JOIN products p ON p.id = i.productId
      LEFT JOIN product_variants v ON v.id = i.variantId
      LEFT JOIN products vp ON vp.id = v.productId
      WHERE i.trackInventory = true AND (i.onHand - i.reserved) <= i.lowStockThreshold
        AND (p.id IS NULL OR p.hasVariants = false) AND (v.id IS NULL OR v.isActive = true)
      ORDER BY available ASC LIMIT 12`,
    prisma.order.groupBy({ by: ['status'], where: { placedAt: { gte: from, lte: to } }, _count: { _all: true } }),
  ]);

  const body: DashboardDTO = {
    range: { from: from.toISOString(), to: to.toISOString() },
    totals: {
      revenue: (revenue._sum.grandTotal ?? new Prisma.Decimal(0)).toFixed(2),
      orders,
      pendingOrders,
      awaitingPaymentVerification: awaiting,
      customers,
      newCustomers,
      products,
      publishedProducts: published,
      lowStock: Number(stockCounts[0]?.low ?? 0),
      outOfStock: Number(stockCounts[0]?.out ?? 0),
    },
    salesByDay: byDay.map((d) => ({ date: d.day, revenue: (d.revenue ?? new Prisma.Decimal(0)).toFixed(2), orders: Number(d.orders) })),
    topSellers: top.map((t) => ({ productId: t.productId, title: t.title, quantity: Number(t.quantity), revenue: new Prisma.Decimal(t.revenue).toFixed(2) })),
    categoryRevenue: byCategory.map((c) => ({ category: c.category, revenue: new Prisma.Decimal(c.revenue).toFixed(2) })),
    paymentsByMethod: payments.map((p) => ({ method: p.method, count: p._count._all, amount: (p._sum.amount ?? new Prisma.Decimal(0)).toFixed(2) })),
    ordersByStatus: byStatus.map((s) => ({ status: s.status, count: s._count._all })),
    lowStockItems: lowItems.map((l) => ({ inventoryId: l.inventoryId, sku: l.sku, title: l.title, available: Number(l.available), threshold: Number(l.threshold) })),
  };
  res.json(body);
});

adminOpsRouter.get('/notifications', async (_req, res) => {
  const rows = await prisma.notification.findMany({ where: { audience: 'staff' }, orderBy: { createdAt: 'desc' }, take: 20 });
  res.json({ notifications: rows, unread: rows.filter((r) => !r.readAt).length });
});

adminOpsRouter.post('/notifications/read', async (_req, res) => {
  await prisma.notification.updateMany({ where: { audience: 'staff', readAt: null }, data: { readAt: new Date() } });
  res.json({ ok: true });
});

// ───────────── Inventory ─────────────

adminOpsRouter.get('/inventory', requirePermission('inventory.read'), async (req, res) => {
  const q = parse(pageQ.extend({ filter: z.enum(['all', 'low', 'out']).default('all') }), req.query);
  const like = q.q ? `%${q.q.replace(/[%_]/g, '')}%` : null;
  const filterSql =
    q.filter === 'low'
      ? Prisma.sql`AND i.trackInventory = true AND (i.onHand - i.reserved) > 0 AND (i.onHand - i.reserved) <= i.lowStockThreshold`
      : q.filter === 'out'
        ? Prisma.sql`AND i.trackInventory = true AND (i.onHand - i.reserved) <= 0`
        : Prisma.empty;
  const searchSql = like
    ? Prisma.sql`AND (COALESCE(v.sku, p.sku) LIKE ${like} OR COALESCE(vp.title, p.title) LIKE ${like} OR v.name LIKE ${like})`
    : Prisma.empty;
  const base = Prisma.sql`
    FROM inventory i
    LEFT JOIN products p ON p.id = i.productId
    LEFT JOIN product_variants v ON v.id = i.variantId
    LEFT JOIN products vp ON vp.id = v.productId
    WHERE (p.id IS NULL OR p.hasVariants = false) ${filterSql} ${searchSql}`;
  const [rows, count] = await Promise.all([
    prisma.$queryRaw<
      { id: string; sku: string; title: string; variantName: string | null; productId: string; onHand: number; reserved: number; lowStockThreshold: number; trackInventory: number; version: number; updatedAt: Date }[]
    >`SELECT i.id, COALESCE(v.sku, p.sku) AS sku, COALESCE(vp.title, p.title) AS title, v.name AS variantName,
             COALESCE(vp.id, p.id) AS productId, i.onHand, i.reserved, i.lowStockThreshold, i.trackInventory, i.version, i.updatedAt
      ${base} ORDER BY (i.onHand - i.reserved) ASC, title ASC LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`,
    prisma.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n ${base}`,
  ]);
  const total = Number(count[0]?.n ?? 0);
  res.json({
    items: rows.map((r) => ({ ...r, trackInventory: Boolean(r.trackInventory), available: r.onHand - r.reserved })),
    total,
    page: q.page,
    pageCount: Math.max(1, Math.ceil(total / q.pageSize)),
  });
});

adminOpsRouter.post('/inventory/:id/adjust', requirePermission('inventory.write'), async (req, res) => {
  const input = parse(inventoryAdjustSchema, req.body);
  const result = await prisma.$transaction((tx) => adjustInventory(tx, { ...input, inventoryId: String(req.params.id), actorId: req.user!.id }));
  if (result.crossedLow) await lowStockAlert(result.inventoryId);
  if (result.available > 0) await notifyBackInStock(result.inventoryId);
  await audit(req, 'inventory.adjust', { entityType: 'inventory', entityId: result.inventoryId, metadata: { mode: input.mode, quantity: input.quantity, reason: input.reason, onHand: result.onHand } });
  res.json(result);
});

adminOpsRouter.get('/inventory/:id/history', requirePermission('inventory.read'), async (req, res) => {
  const rows = await prisma.inventoryTransaction.findMany({
    where: { inventoryId: String(req.params.id) },
    orderBy: { createdAt: 'desc' },
    take: 100,
    include: { actor: { select: { email: true, firstName: true, lastName: true } }, order: { select: { orderNumber: true } } },
  });
  res.json({ history: rows });
});

// ───────────── Customers ─────────────

adminOpsRouter.get('/customers', requirePermission('customers.read'), async (req, res) => {
  const q = parse(pageQ.extend({ status: z.enum(['all', 'active', 'disabled']).default('all') }), req.query);
  const where: Prisma.UserWhereInput = {
    roleId: null,
    ...(q.status !== 'all' ? { isActive: q.status === 'active' } : {}),
    ...(q.q ? { OR: [{ email: { contains: q.q } }, { firstName: { contains: q.q } }, { lastName: { contains: q.q } }, { phone: { contains: q.q } }] } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.user.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
      select: { id: true, email: true, firstName: true, lastName: true, phone: true, isActive: true, emailVerifiedAt: true, createdAt: true, lastLoginAt: true, _count: { select: { orders: true } } },
    }),
    prisma.user.count({ where }),
  ]);
  const spend = rows.length
    ? await prisma.order.groupBy({ by: ['userId'], where: { userId: { in: rows.map((r) => r.id) }, paymentStatus: 'PAID' }, _sum: { grandTotal: true } })
    : [];
  res.json({
    customers: rows.map((r) => ({
      ...r,
      orderCount: r._count.orders,
      totalSpent: (spend.find((s) => s.userId === r.id)?._sum.grandTotal ?? new Prisma.Decimal(0)).toFixed(2),
      _count: undefined,
    })),
    total,
    page: q.page,
    pageCount: Math.max(1, Math.ceil(total / q.pageSize)),
  });
});

adminOpsRouter.get('/customers/:id', requirePermission('customers.read'), async (req, res) => {
  const c = await prisma.user.findFirst({
    where: { id: String(req.params.id), roleId: null },
    select: {
      id: true, email: true, firstName: true, lastName: true, phone: true, isActive: true, emailVerifiedAt: true, createdAt: true, lastLoginAt: true,
      addresses: { orderBy: { isDefault: 'desc' } },
      orders: { orderBy: { placedAt: 'desc' }, take: 20, select: { id: true, orderNumber: true, status: true, paymentStatus: true, grandTotal: true, placedAt: true } },
      _count: { select: { wishlistItems: true, reviews: true, supportTickets: true } },
    },
  });
  if (!c) throw notFound('Customer not found.');
  res.json({ customer: { ...c, orders: c.orders.map((o) => ({ ...o, grandTotal: o.grandTotal.toFixed(2) })) } });
});

adminOpsRouter.patch('/customers/:id', requirePermission('customers.write'), async (req, res) => {
  const { isActive, emailVerified } = parse(customerUpdateSchema, req.body);
  const id = String(req.params.id);
  const cur = await prisma.user.findFirst({ where: { id, roleId: null } });
  if (!cur) throw notFound('Customer not found.');
  await prisma.user.update({
    where: { id },
    data: {
      ...(isActive !== undefined ? { isActive } : {}),
      // Manual verification (e.g. confirmed by phone) when the customer can’t receive the email.
      ...(emailVerified && !cur.emailVerifiedAt ? { emailVerifiedAt: new Date() } : {}),
    },
  });
  if (isActive === false) await destroyAllSessions(id); // sign them out everywhere
  if (isActive !== undefined) await audit(req, isActive ? 'customer.enable' : 'customer.disable', { entityType: 'user', entityId: id });
  if (emailVerified && !cur.emailVerifiedAt) await audit(req, 'customer.email_verified_manually', { entityType: 'user', entityId: id });
  res.json({ ok: true });
});

// ───────────── Staff ─────────────

const staffSelect = {
  id: true, email: true, firstName: true, lastName: true, isActive: true, lastLoginAt: true, createdAt: true, emailVerifiedAt: true,
  role: { select: { key: true, name: true } },
} as const;

adminOpsRouter.get('/staff', requirePermission('staff.manage'), async (_req, res) => {
  const staff = await prisma.user.findMany({ where: { roleId: { not: null } }, orderBy: { createdAt: 'asc' }, select: staffSelect });
  res.json({ staff, roles: Object.entries(ROLES).map(([key, r]) => ({ key, name: r.name, description: r.description })) });
});

async function activeSuperAdmins(excludeId?: string) {
  return prisma.user.count({ where: { isActive: true, role: { key: 'super_admin' }, ...(excludeId ? { NOT: { id: excludeId } } : {}) } });
}

/**
 * Adds a staff member. New people get an account with an unusable random password and an
 * emailed set-password link (72 h). Without SMTP the link is returned once to the Super Admin
 * to share securely — it is never logged. Existing customers are promoted instead.
 */
adminOpsRouter.post('/staff', requirePermission('staff.manage'), async (req, res) => {
  const input = parse(staffCreateSchema, req.body);
  const role = await prisma.role.findUniqueOrThrow({ where: { key: input.roleKey } });
  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing?.roleId) throw conflict('This person is already a staff member.');
  const user = existing
    ? await prisma.user.update({ where: { id: existing.id }, data: { roleId: role.id, isActive: true }, select: staffSelect })
    : await prisma.user.create({
        data: { email: input.email, firstName: input.firstName, lastName: input.lastName, passwordHash: await hashPassword(randomToken(32)), roleId: role.id },
        select: staffSelect,
      });
  let inviteUrl: string | undefined;
  let emailStatus: string | undefined;
  if (!existing) {
    const token = await issueAuthToken(user.id, 'PASSWORD_RESET', 72 * 3600 * 1000);
    const url = `${env.APP_URL}/reset-password?token=${encodeURIComponent(token)}`;
    emailStatus = await sendEmail(user.email, 'staff_invite', staffInviteEmail(await getBrand(), user.firstName, role.name, url));
    if (!emailConfigured() || emailStatus !== 'sent') inviteUrl = url;
  }
  await audit(req, 'staff.add', { entityType: 'user', entityId: user.id, metadata: { email: user.email, role: role.key, promoted: Boolean(existing) } });
  res.status(201).json({ staff: user, inviteUrl, emailStatus, promotedExistingAccount: Boolean(existing) });
});

adminOpsRouter.patch('/staff/:id', requirePermission('staff.manage'), async (req, res) => {
  const input = parse(staffUpdateSchema, req.body);
  const id = String(req.params.id);
  if (id === req.user!.id) throw forbidden('You can’t change your own role or status. Ask another Super Admin.');
  const target = await prisma.user.findFirst({ where: { id, roleId: { not: null } }, include: { role: true } });
  if (!target) throw notFound('Staff member not found.');
  const losingSuper =
    target.role?.key === 'super_admin' && ((input.roleKey !== undefined && input.roleKey !== 'super_admin') || input.isActive === false);
  if (losingSuper && (await activeSuperAdmins(id)) === 0) throw conflict('There must always be at least one active Super Admin.');
  const roleId = input.roleKey === undefined ? undefined : input.roleKey === null ? null : (await prisma.role.findUniqueOrThrow({ where: { key: input.roleKey } })).id;
  const user = await prisma.user.update({ where: { id }, data: { roleId, isActive: input.isActive }, select: staffSelect });
  // Permission changes take effect immediately: sign them out so the next request re-reads access.
  await destroyAllSessions(id);
  await audit(req, 'staff.update', { entityType: 'user', entityId: id, metadata: { role: input.roleKey, isActive: input.isActive } });
  res.json({ staff: user });
});

// ───────────── Settings ─────────────

adminOpsRouter.get('/settings', requirePermission('settings.write'), async (_req, res) => {
  const rows = await prisma.setting.findMany();
  const values = Object.fromEntries(
    Object.entries(SETTING_DEFAULTS).map(([k, d]) => {
      const row = rows.find((r) => r.key === k);
      const v = row?.value;
      return [k, d.value && typeof d.value === 'object' && v && typeof v === 'object' ? { ...(d.value as object), ...(v as object) } : v ?? d.value];
    }),
  );
  res.json({
    settings: values,
    integrations: {
      smtp: emailConfigured(),
      emailProvider: emailProvider(),
      adminAlertEmail: Boolean(env.ADMIN_ALERT_EMAIL),
      paystack: env.PAYSTACK_SECRET_KEY ? (env.PAYSTACK_SECRET_KEY.startsWith('sk_live_') ? 'live' : 'test') : 'unconfigured',
      cloudinary: Boolean(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET),
    },
  });
});

adminOpsRouter.put('/settings', requirePermission('settings.write'), async (req, res) => {
  const body = parse(z.record(z.string(), z.unknown()), req.body);
  const fields: Record<string, string[]> = {};
  const updates: { key: SettingsKey; value: unknown }[] = [];
  for (const [key, value] of Object.entries(body)) {
    const schema = SETTINGS_SCHEMAS[key as SettingsKey];
    if (!schema) {
      fields[key] = ['Unknown setting'];
      continue;
    }
    const r = schema.safeParse(value);
    if (!r.success) for (const i of r.error.issues) (fields[[key, ...i.path].join('.')] ??= []).push(i.message);
    else updates.push({ key: key as SettingsKey, value: r.data });
  }
  if (Object.keys(fields).length) throw badRequest('Please check the highlighted settings.', fields);
  const bank = updates.find((u) => u.key === 'bank.transfer')?.value as { enabled: boolean; bankName: string; accountName: string; accountNumber: string } | undefined;
  if (bank?.enabled && (!bank.bankName || !bank.accountName || bank.accountNumber.length !== 10)) {
    throw badRequest('To enable bank transfer, enter the bank, account name and a 10-digit NUBAN account number.', { 'bank.transfer.accountNumber': ['10 digits required'] });
  }
  await prisma.$transaction(
    updates.map((u) =>
      prisma.setting.upsert({
        where: { key: u.key },
        update: { value: u.value as Prisma.InputJsonValue, updatedById: req.user!.id },
        create: { key: u.key, value: u.value as Prisma.InputJsonValue, isPublic: SETTING_DEFAULTS[u.key].public, updatedById: req.user!.id },
      }),
    ),
  );
  invalidateSettingsCache();
  await audit(req, 'settings.update', { metadata: { keys: updates.map((u) => u.key) } });
  res.json({ ok: true, updated: updates.map((u) => u.key) });
});

// ───────────── Delivery zones & pickup ─────────────

adminOpsRouter.get('/delivery', requirePermission('settings.write'), async (_req, res) => {
  const [zones, pickups] = await Promise.all([
    prisma.deliveryZone.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], include: { rates: { orderBy: [{ state: 'asc' }, { city: 'asc' }] } } }),
    prisma.pickupLocation.findMany({ orderBy: { name: 'asc' } }),
  ]);
  res.json({ zones, pickups });
});

async function saveZone(id: string | null, raw: unknown) {
  const input = parse(deliveryZoneSchema, raw);
  const keys = input.rates.map((r) => `${r.state}|${(r.city ?? '').toLowerCase()}`);
  if (new Set(keys).size !== keys.length) throw badRequest('Each state/city rate can only appear once in a zone.', { rates: ['Duplicate state/city'] });
  const { rates, ...zone } = input;
  return prisma.$transaction(async (tx) => {
    const z0 = id ? await tx.deliveryZone.update({ where: { id }, data: zone }) : await tx.deliveryZone.create({ data: zone });
    await tx.deliveryRate.deleteMany({ where: { zoneId: z0.id } });
    if (rates.length) await tx.deliveryRate.createMany({ data: rates.map((r) => ({ ...r, zoneId: z0.id })) });
    return z0;
  });
}

adminOpsRouter.post('/delivery/zones', requirePermission('settings.write'), async (req, res) => {
  const zone = await saveZone(null, req.body);
  await audit(req, 'delivery.zone.create', { entityType: 'delivery_zone', entityId: zone.id, metadata: { name: zone.name } });
  res.status(201).json({ zone });
});

adminOpsRouter.put('/delivery/zones/:id', requirePermission('settings.write'), async (req, res) => {
  if (!(await prisma.deliveryZone.findUnique({ where: { id: String(req.params.id) } }))) throw notFound('Zone not found.');
  const zone = await saveZone(String(req.params.id), req.body);
  await audit(req, 'delivery.zone.update', { entityType: 'delivery_zone', entityId: zone.id, metadata: { name: zone.name } });
  res.json({ zone });
});

adminOpsRouter.delete('/delivery/zones/:id', requirePermission('settings.write'), async (req, res) => {
  const id = String(req.params.id);
  const used = await prisma.order.count({ where: { deliveryZoneId: id } });
  if (used) {
    // Keep history intact: deactivate rather than delete.
    await prisma.deliveryZone.update({ where: { id }, data: { isActive: false } });
  } else {
    await prisma.deliveryZone.delete({ where: { id } }).catch(() => {
      throw notFound('Zone not found.');
    });
  }
  await audit(req, 'delivery.zone.delete', { entityType: 'delivery_zone', entityId: id, metadata: { deactivated: Boolean(used) } });
  res.json({ ok: true, deactivated: Boolean(used) });
});

adminOpsRouter.post('/delivery/pickups', requirePermission('settings.write'), async (req, res) => {
  const pickup = await prisma.pickupLocation.create({ data: parse(pickupSchema, req.body) });
  await audit(req, 'delivery.pickup.create', { entityType: 'pickup', entityId: pickup.id });
  res.status(201).json({ pickup });
});

adminOpsRouter.put('/delivery/pickups/:id', requirePermission('settings.write'), async (req, res) => {
  const data = parse(pickupSchema, req.body);
  const { count } = await prisma.pickupLocation.updateMany({ where: { id: String(req.params.id) }, data });
  if (!count) throw notFound('Pickup location not found.');
  await audit(req, 'delivery.pickup.update', { entityType: 'pickup', entityId: String(req.params.id) });
  res.json({ ok: true });
});

adminOpsRouter.delete('/delivery/pickups/:id', requirePermission('settings.write'), async (req, res) => {
  const { count } = await prisma.pickupLocation.deleteMany({ where: { id: String(req.params.id) } });
  if (!count) throw notFound('Pickup location not found.');
  await audit(req, 'delivery.pickup.delete', { entityType: 'pickup', entityId: String(req.params.id) });
  res.json({ ok: true });
});

// ───────────── Media uploads ─────────────

/** Staff who edit anything with an image (products, categories/brands, banners, branding). */
const UPLOAD_PERMS = ['products.write', 'categories.write', 'promotions.write', 'settings.write'] as const;
function requireAnyUploadPermission(req: Request, _res: Response, next: NextFunction) {
  if (!req.user?.permissions.some((p) => (UPLOAD_PERMS as readonly string[]).includes(p))) return next(forbidden());
  next();
}

/**
 * Default: the browser sends the (already resized) image here and it is saved on the site's own
 * disk under /uploads. The file type is checked from its bytes; only JPEG, PNG, WebP and GIF.
 */
adminOpsRouter.post(
  '/uploads',
  requireAnyUploadPermission,
  express.raw({ type: 'image/*', limit: MAX_UPLOAD_BYTES }),
  async (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw badRequest('Choose an image file to upload.');
    const url = await saveImage(req.body);
    if (!url) throw badRequest('Only JPEG, PNG, WebP or GIF images can be uploaded.');
    await audit(req, 'media.upload', { entityType: 'media', entityId: url, metadata: { bytes: req.body.length } });
    res.status(201).json({ url });
  },
);

/**
 * Optional: when Cloudinary credentials are set, returns a short-lived signature so the browser
 * uploads straight to Cloudinary instead. Without them this returns 501 and the browser uses
 * POST /uploads (the site's own disk).
 */
adminOpsRouter.post('/uploads/signature', requireAnyUploadPermission, async (_req, res) => {
  if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) {
    return res.status(501).json({ error: { code: 'MEDIA_UNCONFIGURED', message: 'Cloudinary is not configured; images are stored on this server.' } });
  }
  const timestamp = Math.floor(Date.now() / 1000);
  const folder = 'sweet-computers/products';
  const allowed = 'jpg,jpeg,png,webp,avif';
  const toSign = `allowed_formats=${allowed}&folder=${folder}&timestamp=${timestamp}`;
  const signature = crypto.createHash('sha1').update(toSign + env.CLOUDINARY_API_SECRET).digest('hex');
  res.json({ cloudName: env.CLOUDINARY_CLOUD_NAME, apiKey: env.CLOUDINARY_API_KEY, timestamp, folder, allowedFormats: allowed, signature, maxBytes: 8 * 1024 * 1024 });
});
