import { Router } from 'express';
import type { CategoryNode } from '@shared/api';
import { prisma } from '../lib/prisma';
import { getPublicSettings } from '../services/settings';

export const publicRouter = Router();

publicRouter.get('/settings/public', async (_req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ settings: await getPublicSettings() });
});

/** Visible category tree, ordered by admin sort order. */
publicRouter.get('/categories', async (_req, res) => {
  const rows = await prisma.category.findMany({
    where: { isVisible: true },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    select: { id: true, parentId: true, name: true, slug: true, description: true, imageUrl: true, sortOrder: true },
  });
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ categories: buildCategoryTree(rows) });
});

/** Builds a tree from flat rows. Children of hidden (absent) parents are dropped. */
export function buildCategoryTree(
  rows: (Omit<CategoryNode, 'children'> & { parentId: string | null })[],
): CategoryNode[] {
  const nodes = new Map<string, CategoryNode>();
  for (const { parentId: _p, ...r } of rows) nodes.set(r.id, { ...r, children: [] });
  const roots: CategoryNode[] = [];
  for (const r of rows) {
    const node = nodes.get(r.id)!;
    if (!r.parentId) roots.push(node);
    else nodes.get(r.parentId)?.children.push(node);
  }
  return roots;
}
