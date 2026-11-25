import { Prisma } from '@prisma/client';
import type { ProductParsed } from '@shared/admin';
import { slugify } from '@shared/categories';
import { prisma } from '../../lib/prisma';
import { badRequest, conflict, notFound } from '../../lib/errors';
import { refreshProductDenormalized } from '../catalog/denormalize';
import { invalidateSearchVocabulary } from '../catalog/search';
import { adjustInventory, lowStockAlert } from './inventory';
import { notifyBackInStock } from '../engage';

type Tx = Prisma.TransactionClient;

/** Full admin view of a product (includes cost prices — guarded by products.read). */
export const adminProductInclude = {
  brand: { select: { id: true, name: true } },
  categories: { select: { categoryId: true, isPrimary: true } },
  images: { orderBy: { sortOrder: 'asc' } },
  attributes: { include: { attribute: { select: { key: true } } } },
  inventory: true,
  variants: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], include: { inventory: true } },
  _count: { select: { orderItems: true } },
} satisfies Prisma.ProductInclude;

export async function uniqueSlug(base: string, excludeId?: string): Promise<string> {
  const root = slugify(base) || 'product';
  for (let i = 1; i < 200; i++) {
    const candidate = i === 1 ? root : `${root}-${i}`;
    const hit = await prisma.product.findFirst({ where: { slug: candidate, ...(excludeId ? { NOT: { id: excludeId } } : {}) }, select: { id: true } });
    if (!hit) return candidate;
  }
  throw conflict('Could not generate a unique URL slug — please set one manually.');
}

async function assertSkusFree(skus: string[], productId?: string) {
  const [p, v] = await Promise.all([
    prisma.product.findMany({ where: { sku: { in: skus }, ...(productId ? { NOT: { id: productId } } : {}) }, select: { sku: true } }),
    prisma.productVariant.findMany({ where: { sku: { in: skus }, ...(productId ? { NOT: { productId } } : {}) }, select: { sku: true } }),
  ]);
  const taken = [...p, ...v].map((r) => r.sku);
  if (taken.length) throw conflict(`SKU already in use: ${[...new Set(taken)].join(', ')}`);
}

async function resolveRelations(input: ProductParsed) {
  if (input.brandId) {
    if (!(await prisma.brand.findUnique({ where: { id: input.brandId }, select: { id: true } }))) throw badRequest('Brand not found.', { brandId: ['Brand not found'] });
  }
  const cats = input.categoryIds.length ? await prisma.category.findMany({ where: { id: { in: input.categoryIds } }, select: { id: true } }) : [];
  if (cats.length !== new Set(input.categoryIds).size) throw badRequest('One or more categories no longer exist.', { categoryIds: ['Unknown category'] });
  const keys = Object.entries(input.attributes).filter(([, v]) => v.trim());
  const attrs = keys.length ? await prisma.attribute.findMany({ where: { key: { in: keys.map(([k]) => k) } } }) : [];
  const unknown = keys.filter(([k]) => !attrs.some((a) => a.key === k)).map(([k]) => k);
  if (unknown.length) throw badRequest(`Unknown attribute(s): ${unknown.join(', ')}`);
  return { attrValues: keys.map(([k, value]) => ({ attributeId: attrs.find((a) => a.key === k)!.id, value })) };
}

function coreData(input: ProductParsed, slug: string) {
  return {
    sku: input.sku,
    title: input.title,
    slug,
    brandId: input.brandId ?? null,
    type: input.type,
    condition: input.condition,
    shortDescription: input.shortDescription,
    description: input.description,
    regularPrice: input.regularPrice,
    salePrice: input.salePrice,
    costPrice: input.costPrice,
    warranty: input.warranty,
    weightKg: input.weightKg,
    lengthCm: input.lengthCm,
    widthCm: input.widthCm,
    heightCm: input.heightCm,
    tags: input.tags,
    isFeatured: input.isFeatured,
    isPublished: input.isPublished,
    hasVariants: input.variants.length > 0,
    specifications: input.specifications.length ? input.specifications : Prisma.JsonNull,
    videoUrl: input.videoUrl ?? null,
    seoTitle: input.seoTitle,
    seoDescription: input.seoDescription,
    softwareVersion: input.softwareVersion,
    systemRequirements: input.systemRequirements,
    licenseInfo: input.licenseInfo,
    licenseProvider: input.licenseProvider,
  } satisfies Prisma.ProductUncheckedCreateInput;
}

async function syncChildren(tx: Tx, productId: string, input: ProductParsed, attrValues: { attributeId: string; value: string }[], actorId: string | null) {
  const lowAlerts: string[] = [];
  await tx.productCategory.deleteMany({ where: { productId } });
  if (input.categoryIds.length) {
    await tx.productCategory.createMany({ data: [...new Set(input.categoryIds)].map((categoryId, i) => ({ productId, categoryId, isPrimary: i === 0 })) });
  }
  await tx.productImage.deleteMany({ where: { productId } });
  if (input.images.length) {
    await tx.productImage.createMany({ data: input.images.map((img, i) => ({ productId, url: img.url, alt: img.alt, isScreenshot: img.isScreenshot, sortOrder: i })) });
  }
  await tx.productAttributeValue.deleteMany({ where: { productId } });
  if (attrValues.length) await tx.productAttributeValue.createMany({ data: attrValues.map((a) => ({ ...a, productId })) });

  const isDigital = input.type === 'DIGITAL';

  // Product-level inventory (simple products).
  if (!input.variants.length) {
    const inv = await tx.inventory.findUnique({ where: { productId } });
    const track = isDigital ? false : input.trackInventory ?? inv?.trackInventory ?? true;
    if (!inv) {
      const created = await tx.inventory.create({ data: { productId, onHand: 0, lowStockThreshold: input.lowStockThreshold ?? 3, trackInventory: track } });
      if (input.stock) {
        await adjustInventory(tx, { inventoryId: created.id, mode: 'set', quantity: input.stock, reason: 'Initial stock (product editor)', actorId, type: 'RESTOCK' });
      }
    } else {
      await tx.inventory.update({ where: { id: inv.id }, data: { trackInventory: track } });
      if ((input.stock !== undefined && input.stock !== inv.onHand) || (input.lowStockThreshold !== undefined && input.lowStockThreshold !== inv.lowStockThreshold)) {
        const r = await adjustInventory(tx, {
          inventoryId: inv.id, mode: 'set', quantity: input.stock ?? inv.onHand, lowStockThreshold: input.lowStockThreshold, reason: 'Edited in product editor', actorId,
        });
        if (r.crossedLow) lowAlerts.push(r.inventoryId);
      }
    }
  }

  // Variants: update by id, create new, delete or deactivate removed ones.
  const existing = await tx.productVariant.findMany({ where: { productId }, include: { inventory: true, _count: { select: { orderItems: true } } } });
  const keepIds = new Set(input.variants.map((v) => v.id).filter(Boolean));
  for (const old of existing) {
    if (keepIds.has(old.id)) continue;
    if (old._count.orderItems > 0) await tx.productVariant.update({ where: { id: old.id }, data: { isActive: false } });
    else await tx.productVariant.delete({ where: { id: old.id } });
  }
  for (const [i, v] of input.variants.entries()) {
    const data = {
      sku: v.sku, name: v.name, options: v.options, regularPrice: v.regularPrice, salePrice: v.salePrice, costPrice: v.costPrice,
      imageUrl: v.imageUrl ?? null, isActive: v.isActive, sortOrder: i,
    };
    const old = v.id ? existing.find((e) => e.id === v.id) : undefined;
    if (v.id && !old) throw badRequest('A variant being edited no longer exists. Reload the product.');
    if (old) {
      await tx.productVariant.update({ where: { id: old.id }, data });
      const inv = old.inventory ?? (await tx.inventory.create({ data: { variantId: old.id, onHand: 0, trackInventory: !isDigital } }));
      if (v.stock !== undefined && v.stock !== inv.onHand) {
        const r = await adjustInventory(tx, { inventoryId: inv.id, mode: 'set', quantity: v.stock, reason: 'Edited in product editor', actorId });
        if (r.crossedLow) lowAlerts.push(r.inventoryId);
      }
    } else {
      const created = await tx.productVariant.create({ data: { ...data, productId } });
      const inv = await tx.inventory.create({ data: { variantId: created.id, onHand: 0, trackInventory: !isDigital } });
      if (v.stock) await adjustInventory(tx, { inventoryId: inv.id, mode: 'set', quantity: v.stock, reason: 'Initial stock (product editor)', actorId, type: 'RESTOCK' });
    }
  }
  return lowAlerts;
}

export async function createProduct(input: ProductParsed, actorId: string | null) {
  await assertSkusFree([input.sku, ...input.variants.map((v) => v.sku)]);
  const { attrValues } = await resolveRelations(input);
  if (input.variants.some((v) => v.id)) throw badRequest('New products cannot reference existing variants.');
  const slug = input.slug ? await ensureSlugFree(input.slug) : await uniqueSlug(input.title);
  const id = await prisma.$transaction(async (tx) => {
    const p = await tx.product.create({ data: coreData(input, slug) });
    await syncChildren(tx, p.id, input, attrValues, actorId);
    return p.id;
  });
  await afterWrite(id);
  return id;
}

export async function updateProduct(id: string, input: ProductParsed, actorId: string | null) {
  const current = await prisma.product.findUnique({ where: { id }, select: { id: true, slug: true } });
  if (!current) throw notFound('Product not found.');
  await assertSkusFree([input.sku, ...input.variants.map((v) => v.sku)], id);
  const { attrValues } = await resolveRelations(input);
  const slug = input.slug && input.slug !== current.slug ? await ensureSlugFree(input.slug, id) : current.slug;
  const lowAlerts = await prisma.$transaction(async (tx) => {
    await tx.product.update({ where: { id }, data: coreData(input, slug) });
    return syncChildren(tx, id, input, attrValues, actorId);
  });
  await afterWrite(id);
  for (const invId of lowAlerts) await lowStockAlert(invId);
  const invs = await prisma.inventory.findMany({ where: { OR: [{ productId: id }, { variant: { productId: id } }] }, select: { id: true } });
  for (const inv of invs) await notifyBackInStock(inv.id);
}

async function ensureSlugFree(slug: string, excludeId?: string) {
  const hit = await prisma.product.findFirst({ where: { slug, ...(excludeId ? { NOT: { id: excludeId } } : {}) }, select: { id: true } });
  if (hit) throw conflict('That URL slug is already used by another product.');
  return slug;
}

async function afterWrite(id: string) {
  await refreshProductDenormalized(prisma, id);
  invalidateSearchVocabulary();
}

/** Products with order history can't be deleted (records must stay intact) — unpublish instead. */
export async function deleteProduct(id: string) {
  const p = await prisma.product.findUnique({ where: { id }, select: { _count: { select: { orderItems: true } } } });
  if (!p) throw notFound('Product not found.');
  if (p._count.orderItems > 0) throw conflict('This product has orders, so it can’t be deleted. Unpublish it instead.');
  await prisma.product.delete({ where: { id } });
  invalidateSearchVocabulary();
}
