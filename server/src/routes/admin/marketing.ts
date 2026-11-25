import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { bannerInputSchema, couponInputSchema, homeSectionUpdateSchema, promotionInputSchema } from '@shared/engage';
import { prisma } from '../../lib/prisma';
import { badRequest, conflict, notFound } from '../../lib/errors';
import { parse } from '../../middleware/validate';
import { requirePermission } from '../../auth/middleware';
import { audit } from '../../services/audit';
import { invalidatePromotionCache } from '../../services/promotions';
import { toCsv } from '../../services/admin/csv';

export const adminMarketingRouter = Router();
const canPromote = requirePermission('promotions.write');

// ───────────── Coupons ─────────────

adminMarketingRouter.get('/coupons', canPromote, async (_req, res) => {
  const coupons = await prisma.coupon.findMany({ orderBy: { createdAt: 'desc' }, include: { _count: { select: { redemptions: true } } } });
  res.json({ coupons });
});

adminMarketingRouter.post('/coupons', canPromote, async (req, res) => {
  const input = parse(couponInputSchema, req.body);
  if (await prisma.coupon.findUnique({ where: { code: input.code } })) throw conflict('A coupon with that code already exists.');
  const coupon = await prisma.coupon.create({ data: input });
  await audit(req, 'coupon.create', { entityType: 'coupon', entityId: coupon.id, metadata: { code: coupon.code } });
  res.status(201).json({ coupon });
});

adminMarketingRouter.put('/coupons/:id', canPromote, async (req, res) => {
  const id = String(req.params.id);
  const input = parse(couponInputSchema, req.body);
  const cur = await prisma.coupon.findUnique({ where: { id } });
  if (!cur) throw notFound('Coupon not found.');
  if (input.code !== cur.code && (await prisma.coupon.findUnique({ where: { code: input.code } }))) throw conflict('A coupon with that code already exists.');
  if (input.code !== cur.code && cur.usedCount > 0) throw badRequest('This coupon has been used, so its code can’t change. Create a new coupon instead.');
  const coupon = await prisma.coupon.update({ where: { id }, data: input });
  await audit(req, 'coupon.update', { entityType: 'coupon', entityId: id, metadata: { code: coupon.code, active: coupon.isActive } });
  res.json({ coupon });
});

adminMarketingRouter.delete('/coupons/:id', canPromote, async (req, res) => {
  const id = String(req.params.id);
  const c = await prisma.coupon.findUnique({ where: { id }, include: { _count: { select: { redemptions: true } } } });
  if (!c) throw notFound('Coupon not found.');
  if (c._count.redemptions) {
    // Keep redemption history: deactivate instead of delete.
    await prisma.coupon.update({ where: { id }, data: { isActive: false } });
  } else {
    await prisma.coupon.delete({ where: { id } });
    await prisma.cart.updateMany({ where: { couponCode: c.code }, data: { couponCode: null } });
  }
  await audit(req, 'coupon.delete', { entityType: 'coupon', entityId: id, metadata: { code: c.code, deactivated: Boolean(c._count.redemptions) } });
  res.json({ ok: true, deactivated: Boolean(c._count.redemptions) });
});

// ───────────── Automatic promotions ─────────────

adminMarketingRouter.get('/promotions', canPromote, async (_req, res) => {
  const promotions = await prisma.promotion.findMany({
    orderBy: [{ isActive: 'desc' }, { priority: 'desc' }, { createdAt: 'desc' }],
    include: {
      products: { select: { product: { select: { id: true, title: true, sku: true } } } },
      categories: { select: { category: { select: { id: true, name: true } } } },
    },
  });
  res.json({ promotions });
});

async function savePromotion(id: string | null, raw: unknown) {
  const { productIds, categoryIds, ...data } = parse(promotionInputSchema, raw);
  const [pc, cc] = await Promise.all([
    prisma.product.count({ where: { id: { in: productIds } } }),
    prisma.category.count({ where: { id: { in: categoryIds } } }),
  ]);
  if (pc !== new Set(productIds).size || cc !== new Set(categoryIds).size) throw badRequest('Some selected products or categories no longer exist.');
  const promo = await prisma.$transaction(async (tx) => {
    const p = id ? await tx.promotion.update({ where: { id }, data }) : await tx.promotion.create({ data });
    await tx.promotionProduct.deleteMany({ where: { promotionId: p.id } });
    await tx.promotionCategory.deleteMany({ where: { promotionId: p.id } });
    if (productIds.length) await tx.promotionProduct.createMany({ data: [...new Set(productIds)].map((productId) => ({ promotionId: p.id, productId })) });
    if (categoryIds.length) await tx.promotionCategory.createMany({ data: [...new Set(categoryIds)].map((categoryId) => ({ promotionId: p.id, categoryId })) });
    return p;
  });
  invalidatePromotionCache();
  return promo;
}

adminMarketingRouter.post('/promotions', canPromote, async (req, res) => {
  const promotion = await savePromotion(null, req.body);
  await audit(req, 'promotion.create', { entityType: 'promotion', entityId: promotion.id, metadata: { name: promotion.name } });
  res.status(201).json({ promotion });
});

adminMarketingRouter.put('/promotions/:id', canPromote, async (req, res) => {
  if (!(await prisma.promotion.findUnique({ where: { id: String(req.params.id) } }))) throw notFound('Promotion not found.');
  const promotion = await savePromotion(String(req.params.id), req.body);
  await audit(req, 'promotion.update', { entityType: 'promotion', entityId: promotion.id, metadata: { name: promotion.name, active: promotion.isActive } });
  res.json({ promotion });
});

adminMarketingRouter.delete('/promotions/:id', canPromote, async (req, res) => {
  const { count } = await prisma.promotion.deleteMany({ where: { id: String(req.params.id) } });
  if (!count) throw notFound('Promotion not found.');
  invalidatePromotionCache();
  await audit(req, 'promotion.delete', { entityType: 'promotion', entityId: String(req.params.id) });
  res.json({ ok: true });
});

/** Lightweight product picker for promotions and homepage sections. */
adminMarketingRouter.get('/product-picker', requirePermission('products.read'), async (req, res) => {
  const { q, ids } = parse(z.object({ q: z.string().trim().max(100).optional(), ids: z.string().max(2000).optional() }), req.query);
  const where: Prisma.ProductWhereInput = ids
    ? { id: { in: ids.split(',').filter(Boolean).slice(0, 50) } }
    : q
      ? { OR: [{ title: { contains: q } }, { sku: { contains: q } }] }
      : {};
  const products = await prisma.product.findMany({ where, take: 20, orderBy: { updatedAt: 'desc' }, select: { id: true, title: true, sku: true, isPublished: true } });
  res.json({ products });
});

// ───────────── Banners ─────────────

adminMarketingRouter.get('/banners', canPromote, async (_req, res) => {
  res.json({ banners: await prisma.banner.findMany({ orderBy: [{ placement: 'asc' }, { sortOrder: 'asc' }] }) });
});

adminMarketingRouter.post('/banners', canPromote, async (req, res) => {
  const banner = await prisma.banner.create({ data: parse(bannerInputSchema, req.body) });
  await audit(req, 'banner.create', { entityType: 'banner', entityId: banner.id, metadata: { title: banner.title } });
  res.status(201).json({ banner });
});

adminMarketingRouter.put('/banners/:id', canPromote, async (req, res) => {
  const data = parse(bannerInputSchema, req.body);
  const { count } = await prisma.banner.updateMany({ where: { id: String(req.params.id) }, data });
  if (!count) throw notFound('Banner not found.');
  await audit(req, 'banner.update', { entityType: 'banner', entityId: String(req.params.id) });
  res.json({ ok: true });
});

adminMarketingRouter.delete('/banners/:id', canPromote, async (req, res) => {
  const { count } = await prisma.banner.deleteMany({ where: { id: String(req.params.id) } });
  if (!count) throw notFound('Banner not found.');
  await audit(req, 'banner.delete', { entityType: 'banner', entityId: String(req.params.id) });
  res.json({ ok: true });
});

// ───────────── Homepage sections ─────────────

adminMarketingRouter.get('/home-sections', canPromote, async (_req, res) => {
  res.json({ sections: await prisma.homeSection.findMany({ orderBy: { sortOrder: 'asc' } }) });
});

adminMarketingRouter.put('/home-sections/:id', canPromote, async (req, res) => {
  const input = parse(homeSectionUpdateSchema, req.body);
  const section = await prisma.homeSection.findUnique({ where: { id: String(req.params.id) } });
  if (!section) throw notFound('Section not found.');
  if (input.config.productIds?.length) {
    const n = await prisma.product.count({ where: { id: { in: input.config.productIds } } });
    if (n !== new Set(input.config.productIds).size) throw badRequest('Some hand-picked products no longer exist.');
  }
  const updated = await prisma.homeSection.update({
    where: { id: section.id },
    data: { title: input.title, isVisible: input.isVisible, sortOrder: input.sortOrder, config: input.config as Prisma.InputJsonValue },
  });
  await audit(req, 'home_section.update', { entityType: 'home_section', entityId: section.id, metadata: { key: section.key, visible: input.isVisible } });
  res.json({ section: updated });
});

// ───────────── Newsletter ─────────────

const canNews = requirePermission('newsletter.manage');

adminMarketingRouter.get('/newsletter', canNews, async (req, res) => {
  const q = parse(
    z.object({ q: z.string().trim().max(100).optional(), status: z.enum(['active', 'unsubscribed', 'all']).default('active'), page: z.coerce.number().int().min(1).default(1) }),
    req.query,
  );
  const where: Prisma.NewsletterSubscriberWhereInput = {
    ...(q.status === 'active' ? { unsubscribedAt: null } : q.status === 'unsubscribed' ? { unsubscribedAt: { not: null } } : {}),
    ...(q.q ? { email: { contains: q.q } } : {}),
  };
  const [subscribers, total, active] = await Promise.all([
    prisma.newsletterSubscriber.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * 50, take: 50 }),
    prisma.newsletterSubscriber.count({ where }),
    prisma.newsletterSubscriber.count({ where: { unsubscribedAt: null } }),
  ]);
  res.json({ subscribers, total, active, page: q.page, pageCount: Math.max(1, Math.ceil(total / 50)) });
});

adminMarketingRouter.get('/newsletter/export.csv', canNews, async (req, res) => {
  const rows = await prisma.newsletterSubscriber.findMany({ where: { unsubscribedAt: null }, orderBy: { createdAt: 'asc' } });
  await audit(req, 'newsletter.export', { metadata: { count: rows.length } });
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="newsletter-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(toCsv([['email', 'subscribed_at', 'source'], ...rows.map((r) => [r.email, r.createdAt.toISOString(), r.source ?? ''])]));
});

adminMarketingRouter.post('/newsletter/:id/unsubscribe', canNews, async (req, res) => {
  const { count } = await prisma.newsletterSubscriber.updateMany({ where: { id: String(req.params.id), unsubscribedAt: null }, data: { unsubscribedAt: new Date() } });
  if (!count) throw notFound('Subscriber not found or already unsubscribed.');
  await audit(req, 'newsletter.unsubscribe', { entityType: 'newsletter', entityId: String(req.params.id) });
  res.json({ ok: true });
});
