import { Router } from 'express';
import { SESSION_COOKIE } from '@shared/api';
import { changePasswordSchema, updateProfileSchema } from '@shared/schemas/auth';
import { prisma } from '../lib/prisma';
import { HttpError, badRequest, notFound } from '../lib/errors';
import { addressSchema } from '@shared/cart';
import { cardsByIds } from '../services/catalog/products';
import { parse } from '../middleware/validate';
import { requireAuth } from '../auth/middleware';
import { hashPassword, verifyPassword } from '../auth/password';
import { destroyAllSessions, toSessionUser, userWithRole } from '../auth/session';
import { rateLimit } from '../middleware/rateLimit';
import { audit } from '../services/audit';
import { getBrand, sendEmail } from '../services/email/mailer';
import { passwordChangedEmail } from '../services/email/templates';

export const accountRouter = Router();
accountRouter.use(requireAuth);

accountRouter.patch('/profile', async (req, res) => {
  const input = parse(updateProfileSchema, req.body);
  const user = await prisma.user.update({
    where: { id: req.user!.id },
    data: { firstName: input.firstName, lastName: input.lastName, phone: input.phone ?? null },
    include: userWithRole,
  });
  res.json({ user: toSessionUser(user) });
});

accountRouter.post(
  '/change-password',
  rateLimit({ name: 'change-pw', max: 10, windowSeconds: 900, key: (req) => req.user?.id ?? null }),
  async (req, res) => {
    const input = parse(changePasswordSchema, req.body);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
    if (!(await verifyPassword(input.currentPassword, user.passwordHash))) {
      throw new HttpError(400, 'WRONG_PASSWORD', 'Your current password is incorrect.', {
        currentPassword: ['Your current password is incorrect.'],
      });
    }
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(input.newPassword) } });
    // Sign out every other device; keep this one.
    await destroyAllSessions(user.id, req.cookies?.[SESSION_COOKIE] as string | undefined);
    await sendEmail(user.email, 'password_changed', passwordChangedEmail(await getBrand(), user.firstName));
    await audit(req, 'auth.password.changed', { entityType: 'user', entityId: user.id });
    res.json({ ok: true });
  },
);

// ── Addresses ──

const addressSelect = {
  id: true, label: true, fullName: true, phone: true, line1: true, line2: true, city: true, state: true, landmark: true, isDefault: true,
} as const;

accountRouter.get('/addresses', async (req, res) => {
  const addresses = await prisma.address.findMany({
    where: { userId: req.user!.id },
    orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
    select: addressSelect,
  });
  res.json({ addresses });
});

const MAX_ADDRESSES = 20;

accountRouter.post('/addresses', async (req, res) => {
  const input = parse(addressSchema, req.body);
  const userId = req.user!.id;
  const address = await prisma.$transaction(async (tx) => {
    const count = await tx.address.count({ where: { userId } });
    if (count >= MAX_ADDRESSES) throw badRequest(`You can save up to ${MAX_ADDRESSES} addresses.`);
    const isDefault = input.isDefault || count === 0; // first address becomes the default
    if (isDefault) await tx.address.updateMany({ where: { userId }, data: { isDefault: false } });
    const { isDefault: _ignored, ...data } = input;
    return tx.address.create({ data: { ...data, userId, isDefault }, select: addressSelect });
  });
  res.status(201).json({ address });
});

accountRouter.put('/addresses/:id', async (req, res) => {
  const input = parse(addressSchema, req.body);
  const userId = req.user!.id;
  const address = await prisma.$transaction(async (tx) => {
    const existing = await tx.address.findFirst({ where: { id: String(req.params.id), userId } });
    if (!existing) throw notFound('Address not found.');
    if (input.isDefault) await tx.address.updateMany({ where: { userId }, data: { isDefault: false } });
    const { isDefault, ...data } = input;
    return tx.address.update({
      where: { id: existing.id },
      // An address can't be un-defaulted directly — choose another default instead.
      data: { ...data, line2: data.line2 ?? null, landmark: data.landmark ?? null, label: data.label ?? null, isDefault: isDefault || existing.isDefault },
      select: addressSelect,
    });
  });
  res.json({ address });
});

accountRouter.delete('/addresses/:id', async (req, res) => {
  const userId = req.user!.id;
  await prisma.$transaction(async (tx) => {
    const existing = await tx.address.findFirst({ where: { id: String(req.params.id), userId } });
    if (!existing) throw notFound('Address not found.');
    await tx.address.delete({ where: { id: existing.id } });
    if (existing.isDefault) {
      const next = await tx.address.findFirst({ where: { userId }, orderBy: { updatedAt: 'desc' } });
      if (next) await tx.address.update({ where: { id: next.id }, data: { isDefault: true } });
    }
  });
  res.json({ ok: true });
});

// ── Orders (read-only list; ordering arrives with payments in Phase 4) ──

accountRouter.get('/orders', async (req, res) => {
  const orders = await prisma.order.findMany({
    where: { userId: req.user!.id },
    orderBy: { placedAt: 'desc' },
    take: 50,
    select: {
      id: true, orderNumber: true, status: true, paymentStatus: true, fulfillmentStatus: true,
      grandTotal: true, currency: true, placedAt: true, _count: { select: { items: true } },
    },
  });
  res.json({
    orders: orders.map((o) => ({
      ...o,
      grandTotal: o.grandTotal.toFixed(2),
      itemCount: o._count.items,
      _count: undefined,
    })),
  });
});

// ── Wishlist with product cards ──

accountRouter.get('/wishlist', async (req, res) => {
  const rows = await prisma.wishlistItem.findMany({ where: { userId: req.user!.id }, orderBy: { createdAt: 'desc' }, select: { productId: true } });
  res.json({ products: await cardsByIds(rows.map((r) => r.productId)) });
});
