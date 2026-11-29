/**
 * BASE SEED — safe to run in production, idempotent, never overwrites existing data.
 *  - Syncs roles and permissions from shared/permissions.ts (adds missing grants, removes
 *    grants no longer defined for *system* roles).
 *  - Creates the initial category taxonomy and attributes ONLY if they don't exist yet.
 *  - Creates missing store settings with empty/neutral defaults (existing values untouched).
 *  - Creates default homepage section records (visibility only, no content).
 *
 * Usage: npm run seed:base
 */
import { PrismaClient, Prisma } from '@prisma/client';
import { PERMISSIONS, ROLES, type PermissionKey } from '../shared/permissions';
import { INITIAL_ATTRIBUTES, INITIAL_CATEGORIES, childSlug } from '../shared/categories';
import { SETTING_DEFAULTS } from '../shared/settings';

const prisma = new PrismaClient();

const HOME_SECTIONS = [
  ['hero', 'Hero carousel'],
  ['shop_by_category', 'Shop by Category'],
  ['featured', 'Featured Products'],
  ['latest', 'Latest Arrivals'],
  ['best_sellers', 'Best Sellers'],
  ['special_offers', 'Special Offers'],
  ['laptops', 'Laptop Collection'],
  ['accessories', 'Computer Accessories'],
  ['networking', 'Networking and Communications'],
  ['recommended', 'Recommended for You'],
  ['recently_viewed', 'Recently Viewed'],
  ['why_us', 'Why Shop With Us'],
  ['reviews', 'Customer Reviews'],
  ['brands', 'Brands We Sell'],
  ['newsletter', 'Newsletter'],
] as const;

async function seedPermissions() {
  for (const [key, description] of Object.entries(PERMISSIONS)) {
    await prisma.permission.upsert({ where: { key }, update: { description }, create: { key, description } });
  }
  const perms = await prisma.permission.findMany();
  const permId = new Map(perms.map((p) => [p.key, p.id]));

  for (const [key, def] of Object.entries(ROLES)) {
    const role = await prisma.role.upsert({
      where: { key },
      update: { name: def.name, description: def.description, isSystem: true },
      create: { key, name: def.name, description: def.description, isSystem: true },
    });
    const wanted = new Set<string>((def.permissions as readonly PermissionKey[]).map((p) => permId.get(p)!));
    await prisma.rolePermission.deleteMany({ where: { roleId: role.id, permissionId: { notIn: [...wanted] } } });
    await prisma.rolePermission.createMany({
      data: [...wanted].map((permissionId) => ({ roleId: role.id, permissionId })),
      skipDuplicates: true,
    });
  }
  console.log(`✓ ${perms.length} permissions, ${Object.keys(ROLES).length} roles`);
}

async function seedCategories() {
  let created = 0;
  for (const [i, top] of INITIAL_CATEGORIES.entries()) {
    let parent = await prisma.category.findUnique({ where: { slug: top.slug } });
    if (!parent) {
      parent = await prisma.category.create({ data: { name: top.name, slug: top.slug, sortOrder: i } });
      created++;
    }
    for (const [j, name] of top.children.entries()) {
      const slug = childSlug(top.slug, name);
      const exists = await prisma.category.findUnique({ where: { slug } });
      if (!exists) {
        await prisma.category.create({ data: { name, slug, parentId: parent.id, sortOrder: j } });
        created++;
      }
    }
  }
  for (const [i, attr] of INITIAL_ATTRIBUTES.entries()) {
    const a = await prisma.attribute.upsert({
      where: { key: attr.key },
      update: {},
      create: { key: attr.key, name: attr.name, sortOrder: i },
    });
    const cats = await prisma.category.findMany({ where: { slug: { in: attr.categories } }, select: { id: true } });
    await prisma.categoryAttribute.createMany({
      data: cats.map((c) => ({ categoryId: c.id, attributeId: a.id })),
      skipDuplicates: true,
    });
  }
  console.log(`✓ categories (${created} created; existing left untouched), ${INITIAL_ATTRIBUTES.length} attributes`);
}

async function seedSettings() {
  let created = 0;
  for (const [key, def] of Object.entries(SETTING_DEFAULTS)) {
    const exists = await prisma.setting.findUnique({ where: { key } });
    if (!exists) {
      await prisma.setting.create({ data: { key, value: def.value as Prisma.InputJsonValue, isPublic: def.public } });
      created++;
    }
  }
  console.log(`✓ settings (${created} created with empty defaults)`);
}

async function seedHomeSections() {
  for (const [i, [key, title]] of HOME_SECTIONS.entries()) {
    await prisma.homeSection.upsert({ where: { key }, update: {}, create: { key, title, sortOrder: i } });
  }
  console.log(`✓ ${HOME_SECTIONS.length} homepage sections`);
}

async function main() {
  await seedPermissions();
  await seedCategories();
  await seedSettings();
  await seedHomeSections();
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
