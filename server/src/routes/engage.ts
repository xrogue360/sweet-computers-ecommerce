import { Router } from 'express';
import { z } from 'zod';
import { reviewInputSchema, reviewReportSchema, stockAlertSchema, ticketCreateSchema, ticketReplySchema } from '@shared/engage';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { badRequest, conflict, notFound } from '../lib/errors';
import { safeEqual } from '../lib/crypto';
import { parse } from '../middleware/validate';
import { rateLimit } from '../middleware/rateLimit';
import { requireAuth } from '../auth/middleware';
import { audit } from '../services/audit';
import { getBrand, sendEmail } from '../services/email/mailer';
import { basicEmail } from '../services/email/templates';
import { hasPurchased, newsletterToken, notifyStaff, ticketNumber } from '../services/engage';
import { visibleWhere } from '../services/catalog/listing';
import { recomputeProductRating } from '../services/catalog/denormalize';

export const engageRouter = Router();

// ───────────── Reviews ─────────────

async function visibleProduct(slug: string) {
  const p = await prisma.product.findFirst({ where: { AND: [await visibleWhere(), { slug }] }, select: { id: true, title: true } });
  if (!p) throw notFound('Product not found.');
  return p;
}

/** The signed-in customer's own review for a product (any status), so they can edit it. */
engageRouter.get('/products/:slug/my-review', requireAuth, async (req, res) => {
  const p = await visibleProduct(String(req.params.slug));
  const review = await prisma.review.findUnique({ where: { productId_userId: { productId: p.id, userId: req.user!.id } } });
  res.json({ review, verifiedPurchase: await hasPurchased(req.user!.id, p.id) });
});

/**
 * One review per customer per product (DB unique constraint prevents duplicates). Every new or
 * edited review goes to moderation; "Verified purchase" is set only from real paid orders.
 */
engageRouter.post('/products/:slug/reviews', requireAuth, rateLimit({ name: 'review', max: 10, windowSeconds: 3600, key: (r) => r.user?.id ?? null }), async (req, res) => {
  const input = parse(reviewInputSchema, req.body);
  const p = await visibleProduct(String(req.params.slug));
  if (!req.user!.emailVerified) throw badRequest('Please verify your email address before writing a review.');
  const verified = await hasPurchased(req.user!.id, p.id);
  const data = { rating: input.rating, title: input.title, body: input.body, isVerifiedPurchase: verified, status: 'PENDING' as const };
  const review = await prisma.review.upsert({
    where: { productId_userId: { productId: p.id, userId: req.user!.id } },
    update: data,
    create: { ...data, productId: p.id, userId: req.user!.id },
  });
  // An edited review that was live is taken down until re-approved, so ratings update.
  await recomputeProductRating(prisma, p.id);
  await notifyStaff('review_pending', `New review to moderate: ${p.title}`, `${input.rating}★ — ${input.title ?? input.body.slice(0, 80)}`, '/admin/reviews?status=PENDING');
  res.status(201).json({ review, message: 'Thanks! Your review will appear once our team has checked it.' });
});

engageRouter.post('/reviews/:id/report', requireAuth, rateLimit({ name: 'review-report', max: 20, windowSeconds: 3600, key: (r) => r.user?.id ?? null }), async (req, res) => {
  const { reason } = parse(reviewReportSchema, req.body);
  const review = await prisma.review.findFirst({ where: { id: String(req.params.id), status: 'APPROVED' } });
  if (!review) throw notFound('Review not found.');
  if (review.userId === req.user!.id) throw badRequest('You can’t report your own review.');
  const existing = await prisma.reviewReport.findUnique({ where: { reviewId_userId: { reviewId: review.id, userId: req.user!.id } } });
  if (existing) throw conflict('You’ve already reported this review.');
  await prisma.reviewReport.create({ data: { reviewId: review.id, userId: req.user!.id, reason } });
  await notifyStaff('review_reported', 'A review was reported', reason, '/admin/reviews?reported=1');
  res.status(201).json({ ok: true, message: 'Thanks — our team will take a look.' });
});

engageRouter.get('/account/reviews', requireAuth, async (req, res) => {
  const reviews = await prisma.review.findMany({
    where: { userId: req.user!.id },
    orderBy: { updatedAt: 'desc' },
    include: { product: { select: { title: true, slug: true } } },
  });
  res.json({ reviews });
});

// ───────────── Support tickets ─────────────

engageRouter.post('/support/tickets', rateLimit({ name: 'ticket', max: 5, windowSeconds: 3600 }), async (req, res) => {
  const input = parse(ticketCreateSchema, req.body);
  if (input.website) return res.status(201).json({ ok: true }); // honeypot: pretend success to bots
  let orderId: string | null = null;
  if (input.orderNumber) {
    // Only link orders that belong to this email/account, so ticket numbers can't reveal others' orders.
    const order = await prisma.order.findFirst({
      where: { orderNumber: input.orderNumber.toUpperCase(), OR: [{ email: input.email }, ...(req.user ? [{ userId: req.user.id }] : [])] },
      select: { id: true },
    });
    if (!order) throw badRequest('We couldn’t find that order number for your email address.', { orderNumber: ['Order not found for this email'] });
    orderId = order.id;
  }
  const ticket = await prisma.supportTicket.create({
    data: {
      ticketNumber: ticketNumber(),
      userId: req.user?.id ?? null,
      orderId,
      name: input.name,
      email: req.user?.email ?? input.email,
      phone: input.phone ?? null,
      subject: input.subject,
      messages: { create: { body: input.message, authorId: req.user?.id ?? null, isStaff: false } },
    },
  });
  const brand = await getBrand();
  await sendEmail(ticket.email, 'ticket_received', basicEmail(brand, {
    subject: `We received your message [${ticket.ticketNumber}]`,
    heading: 'We’ve received your message',
    paragraphs: [`Hi ${input.name}, thanks for contacting ${brand.storeName}. Your reference is ${ticket.ticketNumber}.`, `Subject: ${input.subject}`, 'We’ll reply to this email address.'],
    cta: req.user ? { label: 'View your request', url: `${env.APP_URL}/account/support` } : undefined,
  }));
  await notifyStaff('support_ticket', `New support request ${ticket.ticketNumber}`, `${input.subject} — from ${input.name}`, `/admin/support?ticket=${ticket.id}`);
  res.status(201).json({ ok: true, ticketNumber: ticket.ticketNumber });
});

const myTicket = async (userId: string, id: string) => {
  const t = await prisma.supportTicket.findFirst({
    where: { id, userId },
    include: { messages: { orderBy: { createdAt: 'asc' }, select: { id: true, body: true, isStaff: true, createdAt: true } }, order: { select: { orderNumber: true } } },
  });
  if (!t) throw notFound('Request not found.');
  return t;
};

engageRouter.get('/account/support', requireAuth, async (req, res) => {
  const tickets = await prisma.supportTicket.findMany({
    where: { userId: req.user!.id },
    orderBy: { updatedAt: 'desc' },
    select: { id: true, ticketNumber: true, subject: true, status: true, createdAt: true, updatedAt: true },
  });
  res.json({ tickets });
});

engageRouter.get('/account/support/:id', requireAuth, async (req, res) => {
  res.json({ ticket: await myTicket(req.user!.id, String(req.params.id)) });
});

engageRouter.post('/account/support/:id/reply', requireAuth, rateLimit({ name: 'ticket-reply', max: 30, windowSeconds: 3600, key: (r) => r.user?.id ?? null }), async (req, res) => {
  const { body } = parse(ticketReplySchema, req.body);
  const t = await myTicket(req.user!.id, String(req.params.id));
  if (t.status === 'CLOSED') throw badRequest('This request is closed. Please open a new one.');
  await prisma.supportTicketMessage.create({ data: { ticketId: t.id, body, authorId: req.user!.id, isStaff: false } });
  await prisma.supportTicket.update({ where: { id: t.id }, data: { status: 'OPEN' } });
  await notifyStaff('support_reply', `Customer replied on ${t.ticketNumber}`, body.slice(0, 200), `/admin/support?ticket=${t.id}`);
  res.json({ ticket: await myTicket(req.user!.id, t.id) });
});

// ───────────── FAQ & content pages ─────────────

engageRouter.get('/faq', async (_req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ items: await prisma.faqItem.findMany({ where: { isVisible: true }, orderBy: [{ category: 'asc' }, { sortOrder: 'asc' }], select: { id: true, question: true, answer: true, category: true } }) });
});

engageRouter.get('/pages', async (_req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ pages: await prisma.cmsPage.findMany({ where: { isPublished: true }, orderBy: { title: 'asc' }, select: { slug: true, title: true } }) });
});

engageRouter.get('/pages/:slug', async (req, res) => {
  const page = await prisma.cmsPage.findFirst({
    where: { slug: String(req.params.slug), isPublished: true },
    select: { slug: true, title: true, body: true, seoTitle: true, seoDescription: true, updatedAt: true },
  });
  if (!page) throw notFound('Page not found.');
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ page });
});

// ───────────── Back-in-stock alerts & newsletter unsubscribe ─────────────

engageRouter.post('/stock-alerts', rateLimit({ name: 'stock-alert', max: 20, windowSeconds: 3600 }), async (req, res) => {
  const input = parse(stockAlertSchema, req.body);
  const p = await prisma.product.findFirst({ where: { AND: [await visibleWhere(), { id: input.productId }] }, select: { id: true } });
  if (!p) throw notFound('Product not found.');
  if (input.variantId && !(await prisma.productVariant.findFirst({ where: { id: input.variantId, productId: p.id } }))) throw notFound('Option not found.');
  const variantId = input.variantId ?? null;
  const existing = await prisma.backInStockAlert.findFirst({ where: { email: input.email, productId: p.id, variantId } });
  if (existing) await prisma.backInStockAlert.update({ where: { id: existing.id }, data: { notifiedAt: null } });
  else await prisma.backInStockAlert.create({ data: { email: input.email, productId: p.id, variantId, userId: req.user?.id ?? null } });
  res.status(201).json({ ok: true, message: 'We’ll email you once when it’s back in stock.' });
});

engageRouter.post('/newsletter/unsubscribe', rateLimit({ name: 'unsub', max: 20, windowSeconds: 3600 }), async (req, res) => {
  const { email, token } = parse(z.object({ email: z.string().trim().toLowerCase().email().max(191), token: z.string().min(10).max(64) }), req.body);
  if (!safeEqual(token, newsletterToken(email))) throw badRequest('This unsubscribe link is invalid.');
  await prisma.newsletterSubscriber.updateMany({ where: { email, unsubscribedAt: null }, data: { unsubscribedAt: new Date() } });
  await audit(req, 'newsletter.unsubscribe.self', { metadata: { via: 'link' } });
  res.json({ ok: true });
});

// ───────────── Digital downloads & licences ─────────────

/** Licences are only shown once ISSUED (which happens only after verified payment). */
engageRouter.get('/account/downloads', requireAuth, async (req, res) => {
  const rows = await prisma.digitalEntitlement.findMany({
    where: { userId: req.user!.id },
    orderBy: { createdAt: 'desc' },
    include: { orderItem: { select: { title: true, sku: true, order: { select: { orderNumber: true } } } } },
  });
  res.json({
    entitlements: rows.map((r) => ({
      id: r.id,
      title: r.orderItem.title,
      sku: r.orderItem.sku,
      orderNumber: r.orderItem.order.orderNumber,
      status: r.status,
      licenseKey: r.status === 'ISSUED' ? r.licenseKey : null,
      downloadUrl: r.status === 'ISSUED' ? r.downloadUrl : null,
      issuedAt: r.issuedAt,
    })),
  });
});
