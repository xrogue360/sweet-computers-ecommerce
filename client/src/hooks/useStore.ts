import { useQuery } from '@tanstack/react-query';
import type { CategoryNode } from '@shared/api';
import type { PublicSettings } from '@shared/settings';
import { api } from '@/lib/api';

export function useSettings() {
  return useQuery({
    queryKey: ['public', 'settings'],
    queryFn: () => api<{ settings: PublicSettings }>('/settings/public').then((r) => r.settings),
    staleTime: 5 * 60_000,
  });
}

export function useCategories() {
  return useQuery({
    queryKey: ['public', 'categories'],
    queryFn: () => api<{ categories: CategoryNode[] }>('/categories').then((r) => r.categories),
    staleTime: 5 * 60_000,
  });
}

export function findCategory(tree: CategoryNode[] | undefined, slug: string) {
  for (const top of tree ?? []) {
    if (top.slug === slug) return { category: top, parent: null };
    const child = top.children.find((c) => c.slug === slug);
    if (child) return { category: child, parent: top };
  }
  return null;
}
