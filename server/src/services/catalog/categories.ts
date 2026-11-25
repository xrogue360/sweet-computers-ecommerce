import { prisma } from '../../lib/prisma';

export interface CatRow {
  id: string;
  parentId: string | null;
  name: string;
  slug: string;
  description: string | null;
  imageUrl: string | null;
  sortOrder: number;
  isVisible: boolean;
  seoTitle: string | null;
  seoDescription: string | null;
}

/**
 * All categories, cached briefly in-process (read-through; MySQL stays the source of
 * truth and a restart simply reloads). Admin edits call invalidateCategoryCache().
 */
let cache: { at: number; rows: CatRow[] } | null = null;
const TTL = 60_000;

export async function allCategories(): Promise<CatRow[]> {
  if (cache && Date.now() - cache.at < TTL) return cache.rows;
  const rows = await prisma.category.findMany({
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    select: {
      id: true, parentId: true, name: true, slug: true, description: true, imageUrl: true,
      sortOrder: true, isVisible: true, seoTitle: true, seoDescription: true,
    },
  });
  cache = { at: Date.now(), rows };
  return rows;
}

export function invalidateCategoryCache() {
  cache = null;
}

/** Visible category by slug, with its visible descendant ids and breadcrumb trail. Hidden ancestors hide it. */
export async function resolveCategory(slug: string) {
  const rows = await allCategories();
  const byId = new Map(rows.map((r) => [r.id, r]));
  const cat = rows.find((r) => r.slug === slug);
  if (!cat || !cat.isVisible) return null;

  const trail: CatRow[] = [];
  for (let c: CatRow | undefined = cat; c; c = c.parentId ? byId.get(c.parentId) : undefined) {
    if (!c.isVisible) return null;
    trail.unshift(c);
    if (trail.length > 10) break; // cycle guard
  }

  const ids = new Set([cat.id]);
  let frontier = [cat.id];
  while (frontier.length) {
    const next = rows.filter((r) => r.parentId && frontier.includes(r.parentId) && r.isVisible && !ids.has(r.id)).map((r) => r.id);
    next.forEach((id) => ids.add(id));
    frontier = next;
  }
  return { category: cat, descendantIds: [...ids], breadcrumbs: trail.map((t) => ({ name: t.name, slug: t.slug })) };
}

/** Ids of categories that are hidden directly or through a hidden ancestor. */
export async function hiddenCategoryIds(): Promise<Set<string>> {
  const rows = await allCategories();
  const byId = new Map(rows.map((r) => [r.id, r]));
  const hidden = new Set<string>();
  for (const r of rows) {
    for (let c: CatRow | undefined = r, depth = 0; c && depth < 10; c = c.parentId ? byId.get(c.parentId) : undefined, depth++) {
      if (!c.isVisible) {
        hidden.add(r.id);
        break;
      }
    }
  }
  return hidden;
}
