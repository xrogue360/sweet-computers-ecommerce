import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../../src/app';
import { prisma } from '../../src/lib/prisma';
import { refreshProductDenormalized } from '../../src/services/catalog/denormalize';
import { invalidateCategoryCache } from '../../src/services/catalog/categories';
import { invalidateSearchVocabulary } from '../../src/services/catalog/search';
import { metaForPath, sitemapXml } from '../../src/services/seo';
import { hashPassword } from '../../src/auth/password';
import { browserClient, registerVerified } from '../helpers';

/**
 * Every run creates its own uniquely-named category tree, brands and products so assertions
 * are deterministic even though the test database is never wiped.
 */
const RUN = `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
let app: Express;
const ids: Record<string, string> = {};
let rootSlug = '';
let childSlug = '';
let hiddenSlug = '';

async function product(opts: {
  key: string;
  title: string;
  brandId: string;
  categoryIds: string[];
  price: number;
  sale?: number;
  stock?: number;
  reserved?: number;
  published?: boolean;
  createdDaysAgo?: number;
  sales?: number;
  condition?: 'NEW' | 'REFURBISHED';
  attrs?: Record<string, string>;
  variants?: { name: string; options: Record<string, string>; price: number; sale?: number; stock: number }[];
  cost?: number;
}) {
  const attrRows = await prisma.attribute.findMany();
  const p = await prisma.product.create({
    data: {
      sku: `${RUN}-${opts.key}`.toUpperCase(),
      slug: `${RUN}-${opts.key}`,
      title: `${opts.title} ${RUN}`,
      brandId: opts.brandId,
      regularPrice: opts.price,
      salePrice: opts.sale ?? null,
      costPrice: opts.cost ?? opts.price / 2,
      isPublished: opts.published ?? true,
      hasVariants: Boolean(opts.variants),
      salesCount: opts.sales ?? 0,
      condition: opts.condition ?? 'NEW',
      createdAt: new Date(Date.now() - (opts.createdDaysAgo ?? 0) * 86_400_000),
      categories: { create: opts.categoryIds.map((categoryId, i) => ({ categoryId, isPrimary: i === 0 })) },
      attributes: {
        create: Object.entries(opts.attrs ?? {}).map(([k, value]) => ({ attributeId: attrRows.find((a) => a.key === k)!.id, value })),
      },
      inventory: opts.variants ? undefined : { create: { onHand: opts.stock ?? 10, reserved: opts.reserved ?? 0, lowStockThreshold: 3 } },
    },
  });
  for (const [i, v] of (opts.variants ?? []).entries()) {
    await prisma.productVariant.create({
      data: {
        productId: p.id, sku: `${RUN}-${opts.key}-v${i}`.toUpperCase(), name: v.name, options: v.options,
        regularPrice: v.price, salePrice: v.sale ?? null, inventory: { create: { onHand: v.stock } },
      },
    });
  }
  await refreshProductDenormalized(prisma, p.id);
  ids[opts.key] = p.id;
  return p;
}

const list = (qs: string) => request(app).get(`/api/products?category=${rootSlug}&${qs}`);
const skus = (res: request.Response) => (res.body.products as { sku: string }[]).map((p) => p.sku.replace(`${RUN}-`.toUpperCase(), ''));

beforeAll(async () => {
  app = createApp();
  const root = await prisma.category.create({ data: { name: `Root ${RUN}`, slug: `root-${RUN}` } });
  const child = await prisma.category.create({ data: { name: `Gadgets ${RUN}`, slug: `gadgets-${RUN}`, parentId: root.id } });
  const hidden = await prisma.category.create({ data: { name: `Hidden ${RUN}`, slug: `hidden-${RUN}`, parentId: root.id, isVisible: false } });
  rootSlug = root.slug;
  childSlug = child.slug;
  hiddenSlug = hidden.slug;
  const acme = await prisma.brand.create({ data: { name: `Acme ${RUN}`, slug: `acme-${RUN}` } });
  const zen = await prisma.brand.create({ data: { name: `Zen ${RUN}`, slug: `zen-${RUN}` } });
  invalidateCategoryCache();

  await product({ key: 'alpha', title: 'Alpha Wi-Fi Router', brandId: acme.id, categoryIds: [child.id], price: 50000, sale: 40000, sales: 5, createdDaysAgo: 3, attrs: { ram: '8GB' } });
  await product({ key: 'beta', title: 'Beta Laptop', brandId: acme.id, categoryIds: [root.id], price: 300000, stock: 2, reserved: 2, sales: 50, createdDaysAgo: 10, attrs: { ram: '16GB' } });
  await product({ key: 'gamma', title: 'Gamma Laptop Refurbished', brandId: zen.id, categoryIds: [child.id], price: 150000, stock: 3, sales: 20, createdDaysAgo: 1, condition: 'REFURBISHED', attrs: { ram: '16GB' } });
  await product({
    key: 'delta', title: 'Delta Phone', brandId: zen.id, categoryIds: [child.id], price: 0, createdDaysAgo: 5,
    variants: [
      { name: 'Blue', options: { color: 'Blue' }, price: 120000, sale: 100000, stock: 0 },
      { name: 'Red', options: { color: 'Red' }, price: 110000, stock: 4 },
    ],
  });
  await product({ key: 'draft', title: 'Draft Router', brandId: acme.id, categoryIds: [child.id], price: 1000, published: false });
  await product({ key: 'secret', title: 'Secret Router', brandId: acme.id, categoryIds: [hidden.id], price: 1000 });

  // Ratings come from real approved reviews only.
  const email = `rev-${RUN}@example.test`;
  const u = await prisma.user.create({ data: { email, passwordHash: await hashPassword('x1234567'), firstName: 'Rita', lastName: 'Reviewer' } });
  await prisma.review.create({ data: { productId: ids.gamma!, userId: u.id, rating: 5, status: 'APPROVED', body: 'Great value' } });
  await prisma.review.create({ data: { productId: ids.beta!, userId: u.id, rating: 2, status: 'PENDING', body: 'Pending review' } });
  await refreshProductDenormalized(prisma, ids.gamma!);
  await refreshProductDenormalized(prisma, ids.beta!);
  invalidateSearchVocabulary();
});

afterAll(async () => {
  // Hide this run's category tree so it doesn't appear in the shared test DB storefront (e2e).
  await prisma.category.updateMany({ where: { slug: { in: [rootSlug, childSlug] } }, data: { isVisible: false } });
  await prisma.$disconnect();
});

describe('catalog listing (MySQL)', () => {
  it('lists published products in the category and its visible descendants only', async () => {
    const res = await list('sort=newest');
    expect(res.status).toBe(200);
    expect(skus(res)).toEqual(['GAMMA', 'ALPHA', 'DELTA', 'BETA']);
    expect(res.body.total).toBe(4);
    expect(res.body.category.breadcrumbs.map((b: { slug: string }) => b.slug)).toEqual([rootSlug]);
  });

  it('serialises cards without cost prices and with honest sale/stock data', async () => {
    const res = await list('sort=newest');
    const body = JSON.stringify(res.body);
    expect(body).not.toContain('costPrice');
    const alpha = res.body.products.find((p: { sku: string }) => p.sku.endsWith('ALPHA'));
    expect(alpha).toMatchObject({ price: '40000.00', compareAtPrice: '50000.00', discountPercent: 20 });
    const beta = res.body.products.find((p: { sku: string }) => p.sku.endsWith('BETA'));
    expect(beta.stock).toEqual({ status: 'out_of_stock', available: 0 }); // onHand 2, reserved 2
    expect(beta.rating).toEqual({ average: 0, count: 0 }); // pending review not counted
    const delta = res.body.products.find((p: { sku: string }) => p.sku.endsWith('DELTA'));
    expect(delta).toMatchObject({ hasVariants: true, price: '100000.00', compareAtPrice: '120000.00' });
    expect(delta.stock.status).toBe('in_stock');
  });

  it('sorts by price (effective / variant "from" price), popularity, rating and discount', async () => {
    expect(skus(await list('sort=price_asc'))).toEqual(['ALPHA', 'DELTA', 'GAMMA', 'BETA']);
    expect(skus(await list('sort=price_desc'))).toEqual(['BETA', 'GAMMA', 'DELTA', 'ALPHA']);
    expect(skus(await list('sort=popular'))).toEqual(['BETA', 'GAMMA', 'ALPHA', 'DELTA']);
    expect(skus(await list('sort=rating'))[0]).toBe('GAMMA');
    expect(skus(await list('sort=discount')).slice(0, 2)).toEqual(['ALPHA', 'DELTA']);
  });

  it('filters by brand, price, stock, rating, condition and attributes; facets ignore active filters', async () => {
    const byBrand = await list(`brand=zen-${RUN}`);
    expect(skus(byBrand).sort()).toEqual(['DELTA', 'GAMMA']);
    expect(byBrand.body.facets.brands.map((b: { slug: string; count: number }) => [b.slug, b.count])).toEqual([
      [`acme-${RUN}`, 2],
      [`zen-${RUN}`, 2],
    ]);
    expect(skus(await list('minPrice=100000&maxPrice=200000')).sort()).toEqual(['DELTA', 'GAMMA']);
    expect(skus(await list('inStock=1')).sort()).toEqual(['ALPHA', 'DELTA', 'GAMMA']);
    expect(skus(await list('minRating=4'))).toEqual(['GAMMA']);
    expect(skus(await list('condition=REFURBISHED'))).toEqual(['GAMMA']);
    expect(skus(await list('attr.ram=16GB')).sort()).toEqual(['BETA', 'GAMMA']);
    const facets = (await list('')).body.facets;
    expect(facets.price).toEqual({ min: 40000, max: 300000 });
    expect(facets.attributes.find((a: { key: string }) => a.key === 'ram').values).toEqual([
      { value: '8GB', count: 1 },
      { value: '16GB', count: 2 },
    ]);
  });

  it('paginates', async () => {
    const p1 = await list('sort=price_asc&pageSize=12&page=1');
    expect(p1.body.pageCount).toBe(1);
    const p2 = await list('sort=price_asc&pageSize=12&page=2');
    expect(p2.body.products).toEqual([]);
  });

  it('returns 404 for hidden or unknown categories and 400 for invalid filters', async () => {
    expect((await request(app).get(`/api/products?category=${hiddenSlug}`)).status).toBe(404);
    expect((await request(app).get('/api/products?category=does-not-exist')).status).toBe(404);
    const bad = await request(app).get('/api/products?sort=cheapest');
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields.sort).toBeDefined();
  });
});

describe('search (MySQL)', () => {
  it('matches across punctuation, SKU and brand; ranks title matches first', async () => {
    const res = await request(app).get(`/api/products?q=wifi router ${RUN}`);
    expect(skus(res)).toEqual(['ALPHA']); // draft + hidden-category routers excluded
    expect((await request(app).get(`/api/products?q=${RUN}-gamma`)).body.products[0].sku).toBe(`${RUN}-GAMMA`.toUpperCase());
    expect((await request(app).get(`/api/products?q=zen ${RUN}`)).body.total).toBe(2);
  });

  it('corrects typos when nothing matches', async () => {
    const res = await request(app).get(`/api/products?q=refurbishd ${RUN}`);
    expect(res.body.correctedQuery).toContain('refurbished');
    expect(skus(res)).toEqual(['GAMMA']);
  });

  it('suggests products, categories and brands', async () => {
    const res = await request(app).get(`/api/products/suggest?q=gadgets ${RUN}`);
    expect(res.status).toBe(200);
    expect(res.body.categories.map((c: { slug: string }) => c.slug)).toContain(childSlug);
    const s2 = await request(app).get(`/api/products/suggest?q=acme ${RUN}`);
    expect(s2.body.brands.map((b: { slug: string }) => b.slug)).toContain(`acme-${RUN}`);
    expect(s2.body.products.length).toBe(2);
  });

  it('records search history for signed-in users only, and lets them clear it', async () => {
    const email = `hist-${RUN}@example.test`;
    const c = await browserClient(app);
    await registerVerified(c, { firstName: 'H', lastName: 'S', email, password: 'Passw0rd99' });
    await c.get(`/api/products?q=router ${RUN}`);
    // History is written fire-and-forget: poll (up to 3s) rather than guess a delay on slow machines.
    let queries: string[] = [];
    for (let i = 0; i < 30 && !queries.length; i++) {
      await new Promise((r) => setTimeout(r, 100));
      queries = (await c.get('/api/search/history')).body.queries;
    }
    expect(queries).toEqual([`router ${RUN}`]);
    await c.agent.delete('/api/search/history').set('x-csrf-token', c.csrf);
    expect((await c.get('/api/search/history')).body.queries).toEqual([]);
    expect((await request(app).get('/api/search/history')).status).toBe(401);
  });
});

describe('product detail (MySQL)', () => {
  it('returns variants, stock per variant, breadcrumbs and no cost price', async () => {
    const res = await request(app).get(`/api/products/${RUN}-delta`);
    expect(res.status).toBe(200);
    const p = res.body.product;
    expect(JSON.stringify(p)).not.toMatch(/costPrice|cost/i);
    expect(p.optionKeys).toEqual(['color']);
    expect(p.variants.map((v: { name: string; price: string; stock: { status: string } }) => [v.name, v.price, v.stock.status])).toEqual(
      expect.arrayContaining([
        ['Blue', '100000.00', 'out_of_stock'],
        ['Red', '110000.00', 'in_stock'],
      ]),
    );
    expect(p.breadcrumbs.map((b: { slug: string }) => b.slug)).toEqual([rootSlug, childSlug]);
  });

  it('hides unpublished products and products only in hidden categories', async () => {
    expect((await request(app).get(`/api/products/${RUN}-draft`)).status).toBe(404);
    expect((await request(app).get(`/api/products/${RUN}-secret`)).status).toBe(404);
  });

  it('returns related products, reviews summary and cards by id', async () => {
    const related = await request(app).get(`/api/products/${RUN}-gamma/related`);
    expect(related.body.products.map((p: { id: string }) => p.id)).not.toContain(ids.gamma);
    expect(related.body.products.map((p: { id: string }) => p.id)).toEqual(expect.arrayContaining([ids.alpha, ids.delta]));

    const reviews = await request(app).get(`/api/products/${RUN}-gamma/reviews`);
    expect(reviews.body.summary).toMatchObject({ average: 5, count: 1 });
    expect(reviews.body.reviews[0].author).toBe('Rita R.');

    const byIds = await request(app).get(`/api/products/by-ids?ids=${ids.beta},${ids.draft},${ids.alpha}`);
    expect(byIds.body.products.map((p: { id: string }) => p.id)).toEqual([ids.beta, ids.alpha]);

    const rec = await request(app).get(`/api/products/recommended?viewed=${ids.alpha}`);
    expect(rec.body.products.map((p: { id: string }) => p.id)).not.toContain(ids.alpha);
    expect(rec.body.products.length).toBeGreaterThan(0);
  });
});

describe('home, newsletter, SEO (MySQL)', () => {
  it('builds homepage sections and omits ones without real content', async () => {
    const res = await request(app).get('/api/home');
    expect(res.status).toBe(200);
    const keys = res.body.sections.map((s: { key: string }) => s.key);
    expect(keys).toContain('shop_by_category');
    expect(keys).not.toContain('why_us'); // no admin-written content
    for (const s of res.body.sections) if (s.kind === 'products') expect(s.products.length).toBeGreaterThan(0);
  });

  it('subscribes to the newsletter idempotently without revealing membership', async () => {
    const c = await browserClient(app);
    const email = `news-${RUN}@example.test`;
    const a = await c.post('/api/newsletter', { email });
    const b = await c.post('/api/newsletter', { email: email.toUpperCase() });
    expect(a.status).toBe(200);
    expect(b.body).toEqual(a.body);
    expect(await prisma.newsletterSubscriber.count({ where: { email } })).toBe(1);
    expect((await c.post('/api/newsletter', { email: 'nope' })).status).toBe(400);
  });

  it('lists visible products and categories in the sitemap, excluding drafts and hidden ones', async () => {
    const xml = await sitemapXml();
    expect(xml).toContain(`/product/${RUN}-alpha<`);
    expect(xml).toContain(`/category/${childSlug}<`);
    expect(xml).not.toContain(`${RUN}-draft`);
    expect(xml).not.toContain(`${RUN}-secret`);
    expect(xml).not.toContain(hiddenSlug);
    const res = await request(app).get('/sitemap.xml');
    expect(res.headers['content-type']).toContain('xml');
  });

  it('produces product meta with structured data, and 404 + noindex for unknown/private pages', async () => {
    const meta = await metaForPath(`/product/${RUN}-gamma`);
    expect(meta.title).toContain('Gamma Laptop Refurbished');
    const ld = meta.jsonLd?.[0] as Record<string, unknown>;
    expect(ld['@type']).toBe('Product');
    expect(ld.aggregateRating).toMatchObject({ ratingValue: 5, reviewCount: 1 });
    expect(JSON.stringify(ld)).toContain('RefurbishedCondition');
    expect((meta.jsonLd?.[1] as { '@type': string })['@type']).toBe('BreadcrumbList');
    expect(await metaForPath(`/product/${RUN}-draft`)).toMatchObject({ status: 404, noindex: true });
    expect((await metaForPath('/checkout')).noindex).toBe(true);
    expect((await metaForPath(`/category/${childSlug}`)).title).toContain(`Gadgets ${RUN}`);
  });
});
