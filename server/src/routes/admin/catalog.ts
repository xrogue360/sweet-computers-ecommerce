import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { brandInputSchema, categoryInputSchema, productInputSchema, reorderSchema, type ProductParsed } from '@shared/admin';
import { CONDITIONS } from '@shared/catalog';
import { slugify } from '@shared/categories';
import { prisma } from '../../lib/prisma';
import { badRequest, conflict, notFound } from '../../lib/errors';
import { parse } from '../../middleware/validate';
import { requirePermission } from '../../auth/middleware';
import { audit } from '../../services/audit';
import { invalidateCategoryCache } from '../../services/catalog/categories';
import { invalidateSearchVocabulary } from '../../services/catalog/search';
import { normalizeText } from '../../services/catalog/search-text';
import { recomputeProductSearchText } from '../../services/catalog/denormalize';
import { adminProductInclude, createProduct, deleteProduct, updateProduct } from '../../services/admin/products';
import { IMPORT_COLUMNS, parseCsv, toCsv } from '../../services/admin/csv';
import { listProviders } from '../../services/digital/providers';

export const adminCatalogRouter = Router();

const page = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(5).max(100).default(25),
});

// ───────────── Products ─────────────

const productListQuery = page.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['all', 'published', 'draft']).default('all'),
  stock: z.enum(['all', 'low', 'out']).default('all'),
  categoryId: z.string().max(40).optional(),
  brandId: z.string().max(40).optional(),
  sort: z.enum(['updated', 'title', 'price', 'sales']).default('updated'),
});

adminCatalogRouter.get('/products', requirePermission('products.read'), async (req, res) => {
  const q = parse(productListQuery, req.query);
  const and: Prisma.ProductWhereInput[] = [];
  if (q.q) {
    const t = normalizeText(q.q);
    and.push({ OR: [{ searchText: { contains: t } }, { sku: { contains: q.q } }, { title: { contains: q.q } }] });
  }
  if (q.status !== 'all') and.push({ isPublished: q.status === 'published' });
  if (q.categoryId) and.push({ categories: { some: { categoryId: q.categoryId } } });
  if (q.brandId) and.push({ brandId: q.brandId });
  if (q.stock !== 'all') {
    const f = prisma.inventory.fields;
    const cond: Prisma.InventoryWhereInput =
      q.stock === 'out' ? { trackInventory: true, onHand: { lte: f.reserved } } : { trackInventory: true, onHand: { gt: f.reserved } };
    // Low stock is evaluated precisely below (needs onHand − reserved ≤ threshold); here we narrow to tracked items.
    and.push({ OR: [{ inventory: cond }, { variants: { some: { inventory: cond } } }] });
  }
  const where: Prisma.ProductWhereInput = { AND: and };
  const orderBy: Prisma.ProductOrderByWithRelationInput =
    q.sort === 'title' ? { title: 'asc' } : q.sort === 'price' ? { price: 'asc' } : q.sort === 'sales' ? { salesCount: 'desc' } : { updatedAt: 'desc' };

  let rows = await prisma.product.findMany({
    where,
    orderBy,
    skip: q.stock === 'low' ? 0 : (q.page - 1) * q.pageSize,
    take: q.stock === 'low' ? 2000 : q.pageSize,
    select: {
      id: true, sku: true, title: true, slug: true, isPublished: true, isFeatured: true, type: true, price: true, costPrice: true,
      regularPrice: true, salePrice: true, hasVariants: true, salesCount: true, updatedAt: true,
      brand: { select: { name: true } },
      images: { orderBy: { sortOrder: 'asc' }, take: 1, select: { url: true } },
      inventory: { select: { onHand: true, reserved: true, lowStockThreshold: true, trackInventory: true } },
      variants: { select: { isActive: true, inventory: { select: { onHand: true, reserved: true, lowStockThreshold: true, trackInventory: true } } } },
    },
  });
  const stockOf = (r: (typeof rows)[number]) => {
    const invs = r.hasVariants ? r.variants.filter((v) => v.isActive).map((v) => v.inventory) : [r.inventory];
    const tracked = invs.filter((i): i is NonNullable<typeof i> => Boolean(i && i.trackInventory));
    if (!tracked.length) return { available: null as number | null, low: false, out: false };
    const available = tracked.reduce((n, i) => n + Math.max(0, i.onHand - i.reserved), 0);
    const low = tracked.some((i) => i.onHand - i.reserved > 0 && i.onHand - i.reserved <= i.lowStockThreshold);
    return { available, low, out: available === 0 };
  };
  let total: number;
  if (q.stock === 'low') {
    rows = rows.filter((r) => stockOf(r).low);
    total = rows.length;
    rows = rows.slice((q.page - 1) * q.pageSize, q.page * q.pageSize);
  } else {
    total = await prisma.product.count({ where });
  }
  res.json({
    products: rows.map((r) => ({
      id: r.id, sku: r.sku, title: r.title, slug: r.slug, isPublished: r.isPublished, isFeatured: r.isFeatured, type: r.type,
      price: r.price.toFixed(2), regularPrice: r.regularPrice.toFixed(2), salePrice: r.salePrice?.toFixed(2) ?? null, costPrice: r.costPrice?.toFixed(2) ?? null,
      hasVariants: r.hasVariants, variantCount: r.variants.length, salesCount: r.salesCount, updatedAt: r.updatedAt, brand: r.brand?.name ?? null,
      image: r.images[0]?.url ?? null, stock: stockOf(r),
    })),
    total,
    page: q.page,
    pageCount: Math.max(1, Math.ceil(total / q.pageSize)),
  });
});

adminCatalogRouter.get('/products/export.csv', requirePermission('products.read'), async (req, res) => {
  const rows = await prisma.product.findMany({
    where: { hasVariants: false },
    orderBy: { sku: 'asc' },
    include: {
      brand: true, inventory: true,
      categories: { orderBy: { isPrimary: 'desc' }, include: { category: { select: { slug: true } } } },
      images: { where: { isScreenshot: false }, orderBy: { sortOrder: 'asc' } },
    },
  });
  const csv = toCsv([
    [...IMPORT_COLUMNS],
    ...rows.map((p) => [
      p.sku, p.title, p.brand?.name ?? '', p.categories.map((c) => c.category.slug).join('|'), p.regularPrice.toFixed(2), p.salePrice?.toFixed(2) ?? '',
      p.costPrice?.toFixed(2) ?? '', p.inventory?.onHand ?? '', p.inventory?.lowStockThreshold ?? '', p.condition, p.type, p.warranty ?? '',
      p.shortDescription ?? '', p.description ?? '', p.images.map((i) => i.url).join('|'),
      Array.isArray(p.tags) ? (p.tags as unknown[]).filter((t) => typeof t === 'string').join('|') : '', p.isPublished, p.isFeatured,
    ]),
  ]);
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="products-${new Date().toISOString().slice(0, 10)}.csv"`);
  await audit(req, 'products.export', { metadata: { count: rows.length } });
  res.send(csv);
});

/**
 * Bulk create/update of SIMPLE products by SKU from CSV text. `dryRun: true` validates and
 * reports per-row results without writing. Variant products are managed in the editor.
 */
adminCatalogRouter.post('/products/import', requirePermission('products.write'), async (req, res) => {
  const { csv, dryRun } = parse(z.object({ csv: z.string().min(1).max(3_000_000), dryRun: z.boolean().default(true) }), req.body);
  const table = parseCsv(csv);
  if (table.length < 2) throw badRequest('The file needs a header row and at least one product row.');
  const header = table[0]!.map((h) => h.trim().toLowerCase());
  const missing = ['sku', 'title', 'regular_price'].filter((c) => !header.includes(c));
  if (missing.length) throw badRequest(`Missing required column(s): ${missing.join(', ')}. Expected columns: ${IMPORT_COLUMNS.join(', ')}`);
  if (table.length - 1 > 2000) throw badRequest('Import at most 2,000 rows at a time.');

  const [brands, categories] = await Promise.all([prisma.brand.findMany(), prisma.category.findMany({ select: { id: true, slug: true } })]);
  const bool = (v: string | undefined, d: boolean) => (v === undefined || v.trim() === '' ? d : /^(1|true|yes|y)$/i.test(v.trim()));
  const list = (v: string | undefined) => (v ? v.split('|').map((s) => s.trim()).filter(Boolean) : []);

  const results: { row: number; sku: string; action: 'create' | 'update' | 'error'; errors?: string[] }[] = [];
  const valid: { row: number; existingId: string | null; input: ProductParsed; brandName: string | null }[] = [];
  const seen = new Set<string>();

  for (let i = 1; i < table.length; i++) {
    const cells = table[i]!;
    const get = (col: string) => {
      const idx = header.indexOf(col);
      // Undo the export's formula-injection guard ('=…, '+…, '-…, '@…) on re-import.
      return idx >= 0 ? cells[idx]?.trim().replace(/^'(?=[=+\-@])/, '') : undefined;
    };
    const sku = (get('sku') ?? '').toUpperCase();
    const errors: string[] = [];
    if (seen.has(sku)) errors.push('Duplicate SKU in file');
    seen.add(sku);
    const catSlugs = list(get('category_slugs'));
    const catIds = catSlugs.map((s) => categories.find((c) => c.slug === s)?.id);
    if (catIds.some((c) => !c)) errors.push(`Unknown category slug(s): ${catSlugs.filter((_, j) => !catIds[j]).join(', ')}`);
    const condition = (get('condition') || 'NEW').toUpperCase();
    if (!(CONDITIONS as readonly string[]).includes(condition)) errors.push(`Condition must be one of ${CONDITIONS.join(', ')}`);
    const existing = sku ? await prisma.product.findUnique({ where: { sku }, select: { id: true, hasVariants: true, slug: true } }) : null;
    if (existing?.hasVariants) errors.push('This SKU is a product with variants — edit it in the product editor');

    const brandName = get('brand') || null;
    const parsed = productInputSchema.safeParse({
      sku,
      title: get('title'),
      slug: existing?.slug,
      type: (get('type') || 'PHYSICAL').toUpperCase(),
      condition,
      shortDescription: get('short_description'),
      description: get('description'),
      regularPrice: get('regular_price'),
      salePrice: get('sale_price') ?? '',
      costPrice: get('cost_price') ?? '',
      warranty: get('warranty'),
      tags: list(get('tags')),
      isPublished: bool(get('published'), false),
      isFeatured: bool(get('featured'), false),
      categoryIds: catIds.filter(Boolean),
      images: list(get('image_urls')).map((url) => ({ url })),
      stock: get('stock') === undefined || get('stock') === '' ? undefined : get('stock'),
      lowStockThreshold: get('low_stock_threshold') || undefined,
    });
    if (!parsed.success) errors.push(...parsed.error.issues.map((iss) => `${iss.path.join('.') || 'row'}: ${iss.message}`));
    if (errors.length || !parsed.success) {
      results.push({ row: i + 1, sku, action: 'error', errors });
      continue;
    }
    results.push({ row: i + 1, sku, action: existing ? 'update' : 'create' });
    valid.push({ row: i + 1, existingId: existing?.id ?? null, input: parsed.data, brandName });
  }

  const errorCount = results.filter((r) => r.action === 'error').length;
  if (dryRun || errorCount) {
    // All-or-nothing: nothing is written while any row has errors.
    return res.json({ dryRun: true, committed: false, results, summary: summarize(results) });
  }
  for (const v of valid) {
    let brandId: string | null = null;
    if (v.brandName) {
      const b = brands.find((x) => x.name.toLowerCase() === v.brandName!.toLowerCase());
      brandId = b?.id ?? (await prisma.brand.create({ data: { name: v.brandName, slug: await uniqueBrandSlug(v.brandName) } })).id;
      if (!b) brands.push({ id: brandId, name: v.brandName } as (typeof brands)[number]);
    }
    const input = { ...v.input, brandId };
    if (v.existingId) {
      // Preserve fields CSV doesn't carry (specs, attributes, SEO...) by merging with the current product.
      const cur = await prisma.product.findUniqueOrThrow({ where: { id: v.existingId }, include: adminProductInclude });
      await updateProduct(v.existingId, {
        ...input,
        specifications: Array.isArray(cur.specifications) ? (cur.specifications as ProductParsed['specifications']) : [],
        attributes: Object.fromEntries(cur.attributes.map((a) => [a.attribute.key, a.value])),
        images: input.images.length ? input.images : cur.images.map((i) => ({ url: i.url, alt: i.alt, isScreenshot: i.isScreenshot })),
        seoTitle: cur.seoTitle, seoDescription: cur.seoDescription, videoUrl: cur.videoUrl,
      }, req.user!.id);
    } else {
      await createProduct(input, req.user!.id);
    }
  }
  await audit(req, 'products.import', { metadata: summarize(results) });
  res.json({ dryRun: false, committed: true, results, summary: summarize(results) });
});

function summarize(results: { action: string }[]) {
  return {
    create: results.filter((r) => r.action === 'create').length,
    update: results.filter((r) => r.action === 'update').length,
    error: results.filter((r) => r.action === 'error').length,
  };
}

adminCatalogRouter.get('/products/:id', requirePermission('products.read'), async (req, res) => {
  const p = await prisma.product.findUnique({ where: { id: String(req.params.id) }, include: adminProductInclude });
  if (!p) throw notFound('Product not found.');
  res.json({ product: p });
});

adminCatalogRouter.post('/products', requirePermission('products.write'), async (req, res) => {
  const input = parse(productInputSchema, req.body);
  const id = await createProduct(input, req.user!.id);
  await audit(req, 'product.create', { entityType: 'product', entityId: id, metadata: { sku: input.sku } });
  res.status(201).json({ id });
});

adminCatalogRouter.put('/products/:id', requirePermission('products.write'), async (req, res) => {
  const input = parse(productInputSchema, req.body);
  await updateProduct(String(req.params.id), input, req.user!.id);
  await audit(req, 'product.update', { entityType: 'product', entityId: String(req.params.id), metadata: { sku: input.sku, published: input.isPublished } });
  res.json({ id: req.params.id });
});

adminCatalogRouter.patch('/products/:id/publish', requirePermission('products.write'), async (req, res) => {
  const { isPublished } = parse(z.object({ isPublished: z.boolean() }), req.body);
  const { count } = await prisma.product.updateMany({ where: { id: String(req.params.id) }, data: { isPublished } });
  if (!count) throw notFound('Product not found.');
  invalidateSearchVocabulary();
  await audit(req, isPublished ? 'product.publish' : 'product.unpublish', { entityType: 'product', entityId: String(req.params.id) });
  res.json({ ok: true });
});

adminCatalogRouter.delete('/products/:id', requirePermission('products.write'), async (req, res) => {
  await deleteProduct(String(req.params.id));
  await audit(req, 'product.delete', { entityType: 'product', entityId: String(req.params.id) });
  res.json({ ok: true });
});

/** Options for product forms: categories, brands, attributes. */
adminCatalogRouter.get('/catalog-options', requirePermission('products.read'), async (_req, res) => {
  const [categories, brands, attributes] = await Promise.all([
    prisma.category.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], select: { id: true, name: true, slug: true, parentId: true, isVisible: true } }),
    prisma.brand.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    prisma.attribute.findMany({ orderBy: { sortOrder: 'asc' }, select: { key: true, name: true } }),
  ]);
  res.json({ categories, brands, attributes, licenseProviders: listProviders() });
});

// ───────────── Categories ─────────────

adminCatalogRouter.get('/categories', requirePermission('categories.write'), async (_req, res) => {
  const rows = await prisma.category.findMany({
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    include: { _count: { select: { products: true, children: true } } },
  });
  res.json({ categories: rows });
});

async function categorySlug(name: string, wanted: string | undefined, excludeId?: string) {
  const base = wanted || slugify(name);
  if (!base) throw badRequest('Enter a name or slug.');
  const hit = await prisma.category.findFirst({ where: { slug: base, ...(excludeId ? { NOT: { id: excludeId } } : {}) } });
  if (hit) throw conflict('That slug is already used by another category.');
  return base;
}

async function assertNoCycle(id: string, parentId: string | null | undefined) {
  if (!parentId) return;
  if (parentId === id) throw badRequest('A category can’t be its own parent.');
  let cur: string | null = parentId;
  for (let i = 0; cur && i < 20; i++) {
    if (cur === id) throw badRequest('That would put the category inside its own subcategory.');
    const row: { parentId: string | null } | null = await prisma.category.findUnique({ where: { id: cur }, select: { parentId: true } });
    if (!row) throw badRequest('Parent category not found.');
    cur = row.parentId;
  }
}

adminCatalogRouter.post('/categories', requirePermission('categories.write'), async (req, res) => {
  const input = parse(categoryInputSchema, req.body);
  if (input.parentId && !(await prisma.category.findUnique({ where: { id: input.parentId } }))) throw badRequest('Parent category not found.');
  const sortOrder = input.sortOrder ?? (await prisma.category.count({ where: { parentId: input.parentId ?? null } }));
  const cat = await prisma.category.create({ data: { ...input, slug: await categorySlug(input.name, input.slug), parentId: input.parentId ?? null, sortOrder } });
  invalidateCategoryCache();
  await audit(req, 'category.create', { entityType: 'category', entityId: cat.id, metadata: { name: cat.name } });
  res.status(201).json({ category: cat });
});

adminCatalogRouter.put('/categories/:id', requirePermission('categories.write'), async (req, res) => {
  const id = String(req.params.id);
  const input = parse(categoryInputSchema, req.body);
  const cur = await prisma.category.findUnique({ where: { id } });
  if (!cur) throw notFound('Category not found.');
  await assertNoCycle(id, input.parentId);
  const cat = await prisma.category.update({
    where: { id },
    data: { ...input, slug: input.slug && input.slug !== cur.slug ? await categorySlug(input.name, input.slug, id) : cur.slug, parentId: input.parentId ?? null, sortOrder: input.sortOrder ?? cur.sortOrder },
  });
  if (cat.name !== cur.name) {
    // Category names are part of product search text.
    const products = await prisma.productCategory.findMany({ where: { categoryId: id }, select: { productId: true } });
    for (const p of products) await recomputeProductSearchText(prisma, p.productId);
  }
  invalidateCategoryCache();
  invalidateSearchVocabulary();
  await audit(req, 'category.update', { entityType: 'category', entityId: id, metadata: { name: cat.name, visible: cat.isVisible } });
  res.json({ category: cat });
});

adminCatalogRouter.post('/categories/reorder', requirePermission('categories.write'), async (req, res) => {
  const { items } = parse(reorderSchema, req.body);
  await prisma.$transaction(items.map((i) => prisma.category.update({ where: { id: i.id }, data: { sortOrder: i.sortOrder } })));
  invalidateCategoryCache();
  await audit(req, 'category.reorder', { metadata: { count: items.length } });
  res.json({ ok: true });
});

adminCatalogRouter.delete('/categories/:id', requirePermission('categories.write'), async (req, res) => {
  const id = String(req.params.id);
  const cat = await prisma.category.findUnique({ where: { id }, include: { _count: { select: { products: true, children: true } } } });
  if (!cat) throw notFound('Category not found.');
  if (cat._count.children) throw conflict('Move or delete its subcategories first.');
  if (cat._count.products) throw conflict(`${cat._count.products} product(s) are in this category. Move them first, or hide the category instead.`);
  await prisma.category.delete({ where: { id } });
  invalidateCategoryCache();
  await audit(req, 'category.delete', { entityType: 'category', entityId: id, metadata: { name: cat.name } });
  res.json({ ok: true });
});

// ───────────── Brands ─────────────

async function uniqueBrandSlug(name: string, wanted?: string, excludeId?: string) {
  const base = wanted || slugify(name) || 'brand';
  for (let i = 1; i < 100; i++) {
    const s = i === 1 ? base : `${base}-${i}`;
    if (!(await prisma.brand.findFirst({ where: { slug: s, ...(excludeId ? { NOT: { id: excludeId } } : {}) } }))) return s;
    if (wanted) throw conflict('That slug is already used by another brand.');
  }
  throw conflict('Could not create a unique slug.');
}

adminCatalogRouter.get('/brands', requirePermission('products.read'), async (_req, res) => {
  res.json({ brands: await prisma.brand.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { products: true } } } }) });
});

adminCatalogRouter.post('/brands', requirePermission('categories.write'), async (req, res) => {
  const input = parse(brandInputSchema, req.body);
  if (await prisma.brand.findFirst({ where: { name: input.name } })) throw conflict('A brand with that name already exists.');
  const brand = await prisma.brand.create({ data: { ...input, slug: await uniqueBrandSlug(input.name, input.slug) } });
  await audit(req, 'brand.create', { entityType: 'brand', entityId: brand.id, metadata: { name: brand.name } });
  res.status(201).json({ brand });
});

adminCatalogRouter.put('/brands/:id', requirePermission('categories.write'), async (req, res) => {
  const id = String(req.params.id);
  const input = parse(brandInputSchema, req.body);
  const cur = await prisma.brand.findUnique({ where: { id } });
  if (!cur) throw notFound('Brand not found.');
  if (await prisma.brand.findFirst({ where: { name: input.name, NOT: { id } } })) throw conflict('A brand with that name already exists.');
  const brand = await prisma.brand.update({
    where: { id },
    data: { ...input, slug: input.slug && input.slug !== cur.slug ? await uniqueBrandSlug(input.name, input.slug, id) : cur.slug },
  });
  // Brand names are part of product search text.
  const products = await prisma.product.findMany({ where: { brandId: id }, select: { id: true } });
  for (const p of products) await recomputeProductSearchText(prisma, p.id);
  invalidateSearchVocabulary();
  await audit(req, 'brand.update', { entityType: 'brand', entityId: id, metadata: { name: brand.name } });
  res.json({ brand });
});

adminCatalogRouter.delete('/brands/:id', requirePermission('categories.write'), async (req, res) => {
  const id = String(req.params.id);
  const b = await prisma.brand.findUnique({ where: { id }, include: { _count: { select: { products: true } } } });
  if (!b) throw notFound('Brand not found.');
  if (b._count.products) throw conflict(`${b._count.products} product(s) use this brand. Reassign them first, or hide the brand.`);
  await prisma.brand.delete({ where: { id } });
  await audit(req, 'brand.delete', { entityType: 'brand', entityId: id, metadata: { name: b.name } });
  res.json({ ok: true });
});
