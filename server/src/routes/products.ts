import { Router } from 'express';
import { z } from 'zod';
import { parseListQuery } from '@shared/catalog';
import { prisma } from '../lib/prisma';
import { badRequest, notFound } from '../lib/errors';
import { parse } from '../middleware/validate';
import { requireAuth } from '../auth/middleware';
import { rateLimit } from '../middleware/rateLimit';
import { listProducts } from '../services/catalog/listing';
import { cardsByIds, productBySlug, productReviews, recommended, relatedProducts, suggest } from '../services/catalog/products';
import { logger } from '../lib/logger';

export const catalogRouter = Router();

const idsParam = z
  .string()
  .max(1000)
  .optional()
  .transform((v) => (v ? [...new Set(v.split(',').filter((s) => /^[a-z0-9]{10,40}$/i.test(s)))].slice(0, 24) : []));

function listQuery(raw: Record<string, unknown>) {
  try {
    return parseListQuery(raw);
  } catch (err) {
    if (err instanceof z.ZodError) {
      const fields: Record<string, string[]> = {};
      for (const i of err.issues) (fields[i.path.join('.') || '_'] ??= []).push(i.message);
      throw badRequest('Invalid filters.', fields);
    }
    throw err;
  }
}

catalogRouter.get('/products', async (req, res) => {
  const query = listQuery(req.query as Record<string, unknown>);
  const result = await listProducts(query);
  // Optional account search history (first page of a text search only).
  if (req.user && query.q && query.page === 1) {
    prisma.searchHistory
      .create({ data: { userId: req.user.id, query: query.q.slice(0, 191) } })
      .catch((err) => logger.warn({ err }, 'search history write failed'));
  }
  res.set('Cache-Control', req.user ? 'private, no-store' : 'public, max-age=30');
  res.json(result);
});

catalogRouter.get('/products/suggest', rateLimit({ name: 'suggest', max: 120, windowSeconds: 60 }), async (req, res) => {
  const { q } = parse(z.object({ q: z.string().trim().min(1).max(100) }), req.query);
  res.set('Cache-Control', 'public, max-age=30');
  res.json(await suggest(q));
});

catalogRouter.get('/products/by-ids', async (req, res) => {
  const { ids } = parse(z.object({ ids: idsParam }), req.query);
  res.json({ products: await cardsByIds(ids) });
});

catalogRouter.get('/products/recommended', async (req, res) => {
  const { viewed } = parse(z.object({ viewed: idsParam }), req.query);
  res.json({ products: await recommended(viewed) });
});

catalogRouter.get('/products/:slug', async (req, res) => {
  const found = await productBySlug(String(req.params.slug));
  if (!found) throw notFound('Product not found.');
  res.set('Cache-Control', 'public, max-age=30');
  res.json({ product: found.detail });
});

catalogRouter.get('/products/:slug/related', async (req, res) => {
  const p = await prisma.product.findFirst({ where: { slug: String(req.params.slug), isPublished: true }, select: { id: true } });
  if (!p) throw notFound('Product not found.');
  res.json({ products: await relatedProducts(p.id) });
});

catalogRouter.get('/products/:slug/reviews', async (req, res) => {
  const { page } = parse(z.object({ page: z.coerce.number().int().min(1).max(1000).default(1) }), req.query);
  const p = await prisma.product.findFirst({ where: { slug: String(req.params.slug), isPublished: true }, select: { id: true } });
  if (!p) throw notFound('Product not found.');
  res.json(await productReviews(p.id, page));
});

catalogRouter.get('/brands', async (_req, res) => {
  const brands = await prisma.brand.findMany({
    where: { isVisible: true, products: { some: { isPublished: true } } },
    orderBy: { name: 'asc' },
    select: { name: true, slug: true, logoUrl: true },
  });
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ brands });
});

// ── Account search history (optional feature for signed-in customers) ──
catalogRouter.get('/search/history', requireAuth, async (req, res) => {
  const rows = await prisma.searchHistory.findMany({
    where: { userId: req.user!.id },
    orderBy: { createdAt: 'desc' },
    take: 30,
    select: { query: true },
  });
  const seen = new Set<string>();
  const queries = rows.map((r) => r.query).filter((q) => (seen.has(q.toLowerCase()) ? false : (seen.add(q.toLowerCase()), true)));
  res.json({ queries: queries.slice(0, 8) });
});

catalogRouter.delete('/search/history', requireAuth, async (req, res) => {
  await prisma.searchHistory.deleteMany({ where: { userId: req.user!.id } });
  res.json({ ok: true });
});
