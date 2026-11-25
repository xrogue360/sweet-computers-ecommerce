import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { cmsPageInputSchema, faqInputSchema, reviewModerationSchema, ticketAdminUpdateSchema, ticketReplySchema } from '@shared/engage';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { badRequest, conflict, notFound } from '../../lib/errors';
import { parse } from '../../middleware/validate';
import { requirePermission } from '../../auth/middleware';
import { audit } from '../../services/audit';
import { recomputeProductRating } from '../../services/catalog/denormalize';
import { getBrand, sendEmail } from '../../services/email/mailer';
import { basicEmail } from '../../services/email/templates';
import { listProviders } from '../../services/digital/providers';

export const adminContentRouter = Router();

// ───────────── Review moderation ─────────────

const canModerate = requirePermission('reviews.moderate');

adminContentRouter.get('/reviews', canModerate, async (req, res) => {
  const q = parse(
    z.object({ status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'ALL']).default('PENDING'), reported: z.enum(['1', '0']).optional(), page: z.coerce.number().int().min(1).default(1) }),
    req.query,
  );
  const where: Prisma.ReviewWhereInput = {
    ...(q.status !== 'ALL' ? { status: q.status } : {}),
    ...(q.reported === '1' ? { reports: { some: {} } } : {}),
  };
  const [reviews, total, counts] = await Promise.all([
    prisma.review.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (q.page - 1) * 25,
      take: 25,
      include: {
        product: { select: { title: true, slug: true } },
        user: { select: { firstName: true, lastName: true, email: true } },
        reports: { select: { reason: true, createdAt: true } },
      },
    }),
    prisma.review.count({ where }),
    prisma.review.groupBy({ by: ['status'], _count: { _all: true } }),
  ]);
  res.json({
    reviews,
    total,
    page: q.page,
    pageCount: Math.max(1, Math.ceil(total / 25)),
    counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])),
    reportedCount: await prisma.review.count({ where: { reports: { some: {} }, status: 'APPROVED' } }),
  });
});

adminContentRouter.patch('/reviews/:id', canModerate, async (req, res) => {
  const { status } = parse(reviewModerationSchema, req.body);
  const review = await prisma.review.findUnique({ where: { id: String(req.params.id) } });
  if (!review) throw notFound('Review not found.');
  await prisma.review.update({ where: { id: review.id }, data: { status } });
  if (status !== 'APPROVED') await prisma.reviewReport.deleteMany({ where: { reviewId: review.id } });
  await recomputeProductRating(prisma, review.productId);
  await audit(req, `review.${status.toLowerCase()}`, { entityType: 'review', entityId: review.id });
  res.json({ ok: true });
});

adminContentRouter.post('/reviews/:id/dismiss-reports', canModerate, async (req, res) => {
  await prisma.reviewReport.deleteMany({ where: { reviewId: String(req.params.id) } });
  await audit(req, 'review.reports_dismissed', { entityType: 'review', entityId: String(req.params.id) });
  res.json({ ok: true });
});

// ───────────── Support tickets ─────────────

const canSupport = requirePermission('support.manage');

adminContentRouter.get('/support', canSupport, async (req, res) => {
  const q = parse(
    z.object({ status: z.enum(['OPEN', 'PENDING_CUSTOMER', 'RESOLVED', 'CLOSED', 'ALL']).default('OPEN'), q: z.string().trim().max(100).optional(), page: z.coerce.number().int().min(1).default(1) }),
    req.query,
  );
  const where: Prisma.SupportTicketWhereInput = {
    ...(q.status !== 'ALL' ? { status: q.status } : {}),
    ...(q.q ? { OR: [{ ticketNumber: { contains: q.q } }, { email: { contains: q.q } }, { subject: { contains: q.q } }, { name: { contains: q.q } }] } : {}),
  };
  const [tickets, total, counts] = await Promise.all([
    prisma.supportTicket.findMany({
      where,
      orderBy: [{ priority: 'desc' }, { updatedAt: 'desc' }],
      skip: (q.page - 1) * 25,
      take: 25,
      include: { order: { select: { orderNumber: true } }, _count: { select: { messages: true } } },
    }),
    prisma.supportTicket.count({ where }),
    prisma.supportTicket.groupBy({ by: ['status'], _count: { _all: true } }),
  ]);
  res.json({ tickets, total, page: q.page, pageCount: Math.max(1, Math.ceil(total / 25)), counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])) });
});

const ticketDetail = (id: string) =>
  prisma.supportTicket.findUnique({
    where: { id },
    include: {
      messages: { orderBy: { createdAt: 'asc' }, include: { author: { select: { firstName: true, lastName: true } } } },
      order: { select: { id: true, orderNumber: true, status: true, paymentStatus: true } },
      user: { select: { id: true, email: true } },
    },
  });

adminContentRouter.get('/support/:id', canSupport, async (req, res) => {
  const t = await ticketDetail(String(req.params.id));
  if (!t) throw notFound('Ticket not found.');
  const staff = await prisma.user.findMany({ where: { roleId: { not: null }, isActive: true, role: { permissions: { some: { permission: { key: 'support.manage' } } } } }, select: { id: true, firstName: true, lastName: true } });
  res.json({ ticket: t, staff });
});

adminContentRouter.post('/support/:id/reply', canSupport, async (req, res) => {
  const { body } = parse(ticketReplySchema, req.body);
  const t = await prisma.supportTicket.findUnique({ where: { id: String(req.params.id) } });
  if (!t) throw notFound('Ticket not found.');
  await prisma.supportTicketMessage.create({ data: { ticketId: t.id, body, authorId: req.user!.id, isStaff: true } });
  await prisma.supportTicket.update({ where: { id: t.id }, data: { status: 'PENDING_CUSTOMER', assignedToId: t.assignedToId ?? req.user!.id } });
  const brand = await getBrand();
  const emailStatus = await sendEmail(t.email, 'ticket_reply', basicEmail(brand, {
    subject: `Re: ${t.subject} [${t.ticketNumber}]`,
    heading: `Reply to your request ${t.ticketNumber}`,
    paragraphs: [body, t.userId ? 'You can reply from your account.' : `Reply to ${brand.supportEmail || 'us'} quoting ${t.ticketNumber}.`],
    cta: t.userId ? { label: 'View conversation', url: `${env.APP_URL}/account/support` } : undefined,
  }));
  await audit(req, 'support.reply', { entityType: 'support_ticket', entityId: t.id });
  res.json({ ticket: await ticketDetail(t.id), emailStatus });
});

adminContentRouter.patch('/support/:id', canSupport, async (req, res) => {
  const input = parse(ticketAdminUpdateSchema, req.body);
  if (input.assignedToId) {
    const ok = await prisma.user.findFirst({ where: { id: input.assignedToId, roleId: { not: null } } });
    if (!ok) throw badRequest('Assignee must be a staff member.');
  }
  const { count } = await prisma.supportTicket.updateMany({ where: { id: String(req.params.id) }, data: input });
  if (!count) throw notFound('Ticket not found.');
  await audit(req, 'support.update', { entityType: 'support_ticket', entityId: String(req.params.id), metadata: input });
  res.json({ ticket: await ticketDetail(String(req.params.id)) });
});

// ───────────── FAQ ─────────────

adminContentRouter.get('/faq', canSupport, async (_req, res) => {
  res.json({ items: await prisma.faqItem.findMany({ orderBy: [{ category: 'asc' }, { sortOrder: 'asc' }] }) });
});
adminContentRouter.post('/faq', canSupport, async (req, res) => {
  const item = await prisma.faqItem.create({ data: parse(faqInputSchema, req.body) });
  await audit(req, 'faq.create', { entityType: 'faq', entityId: item.id });
  res.status(201).json({ item });
});
adminContentRouter.put('/faq/:id', canSupport, async (req, res) => {
  const { count } = await prisma.faqItem.updateMany({ where: { id: String(req.params.id) }, data: parse(faqInputSchema, req.body) });
  if (!count) throw notFound('FAQ item not found.');
  await audit(req, 'faq.update', { entityType: 'faq', entityId: String(req.params.id) });
  res.json({ ok: true });
});
adminContentRouter.delete('/faq/:id', canSupport, async (req, res) => {
  const { count } = await prisma.faqItem.deleteMany({ where: { id: String(req.params.id) } });
  if (!count) throw notFound('FAQ item not found.');
  await audit(req, 'faq.delete', { entityType: 'faq', entityId: String(req.params.id) });
  res.json({ ok: true });
});

// ───────────── Content / policy pages ─────────────

const canPages = requirePermission('settings.write');

adminContentRouter.get('/pages', canPages, async (_req, res) => {
  res.json({ pages: await prisma.cmsPage.findMany({ orderBy: { title: 'asc' } }) });
});
adminContentRouter.post('/pages', canPages, async (req, res) => {
  const input = parse(cmsPageInputSchema, req.body);
  if (await prisma.cmsPage.findUnique({ where: { slug: input.slug } })) throw conflict('A page with that URL already exists.');
  const page = await prisma.cmsPage.create({ data: input });
  await audit(req, 'page.create', { entityType: 'page', entityId: page.id, metadata: { slug: page.slug } });
  res.status(201).json({ page });
});
adminContentRouter.put('/pages/:id', canPages, async (req, res) => {
  const id = String(req.params.id);
  const input = parse(cmsPageInputSchema, req.body);
  if (await prisma.cmsPage.findFirst({ where: { slug: input.slug, NOT: { id } } })) throw conflict('A page with that URL already exists.');
  const { count } = await prisma.cmsPage.updateMany({ where: { id }, data: input });
  if (!count) throw notFound('Page not found.');
  await audit(req, 'page.update', { entityType: 'page', entityId: id, metadata: { slug: input.slug, published: input.isPublished } });
  res.json({ ok: true });
});
adminContentRouter.delete('/pages/:id', canPages, async (req, res) => {
  const { count } = await prisma.cmsPage.deleteMany({ where: { id: String(req.params.id) } });
  if (!count) throw notFound('Page not found.');
  await audit(req, 'page.delete', { entityType: 'page', entityId: String(req.params.id) });
  res.json({ ok: true });
});

// ───────────── Digital entitlements ─────────────

const canFulfil = requirePermission('orders.write');

adminContentRouter.get('/digital', canFulfil, async (req, res) => {
  const { status } = parse(z.object({ status: z.enum(['PENDING', 'ISSUED', 'REVOKED', 'ALL']).default('PENDING') }), req.query);
  const rows = await prisma.digitalEntitlement.findMany({
    where: status === 'ALL' ? {} : { status },
    orderBy: { createdAt: 'desc' },
    take: 200,
    include: { orderItem: { select: { title: true, sku: true, order: { select: { orderNumber: true, email: true, customerName: true, paymentStatus: true } } } } },
  });
  res.json({ entitlements: rows, providers: listProviders() });
});

/** Manual fulfilment: staff enter the licence/download details. Only for PAID orders. */
adminContentRouter.post('/digital/:id/issue', canFulfil, async (req, res) => {
  const input = parse(
    z.object({ licenseKey: z.string().trim().max(500).optional(), downloadUrl: z.string().trim().url().max(500).optional(), externalRef: z.string().trim().max(191).optional() })
      .refine((v) => v.licenseKey || v.downloadUrl, 'Enter a licence key or a download link'),
    req.body,
  );
  const ent = await prisma.digitalEntitlement.findUnique({ where: { id: String(req.params.id) }, include: { orderItem: { include: { order: true } } } });
  if (!ent) throw notFound('Entitlement not found.');
  if (ent.orderItem.order.paymentStatus !== 'PAID') throw badRequest('Licences can only be issued for paid orders.');
  if (ent.status === 'ISSUED') throw conflict('This licence has already been issued.');
  await prisma.digitalEntitlement.update({ where: { id: ent.id }, data: { ...input, status: 'ISSUED', issuedAt: new Date() } });
  const brand = await getBrand();
  await sendEmail(ent.orderItem.order.email, 'licence_issued', basicEmail(brand, {
    subject: `Your licence for ${ent.orderItem.title}`,
    heading: 'Your digital product is ready',
    paragraphs: [`Order ${ent.orderItem.order.orderNumber}: ${ent.orderItem.title}.`, 'Sign in to your account to view your licence and download details.'],
    cta: { label: 'Open downloads', url: `${env.APP_URL}/account/downloads` },
  }));
  await audit(req, 'digital.issue', { entityType: 'digital_entitlement', entityId: ent.id, metadata: { manual: true } });
  res.json({ ok: true });
});
