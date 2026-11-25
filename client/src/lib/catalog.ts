import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type {
  HomeResponse,
  ListResponse,
  ProductCardDTO,
  ProductDetailDTO,
  ReviewsResponse,
  SuggestResponse,
} from '@shared/catalog';
import { api } from './api';

export function useProductList(search: string, category?: string) {
  const qs = new URLSearchParams(search);
  qs.delete('category');
  if (category) qs.set('category', category);
  const key = qs.toString();
  return useQuery({
    queryKey: ['catalog', 'list', key],
    queryFn: ({ signal }) => api<ListResponse>(`/products?${key}`, { signal }),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
}

export function useProduct(slug: string) {
  return useQuery({
    queryKey: ['catalog', 'product', slug],
    queryFn: ({ signal }) => api<{ product: ProductDetailDTO }>(`/products/${encodeURIComponent(slug)}`, { signal }).then((r) => r.product),
    staleTime: 30_000,
    enabled: Boolean(slug),
  });
}

export function useRelated(slug: string) {
  return useQuery({
    queryKey: ['catalog', 'related', slug],
    queryFn: () => api<{ products: ProductCardDTO[] }>(`/products/${encodeURIComponent(slug)}/related`).then((r) => r.products),
    staleTime: 60_000,
  });
}

export function useReviews(slug: string, page: number) {
  return useQuery({
    queryKey: ['catalog', 'reviews', slug, page],
    queryFn: () => api<ReviewsResponse>(`/products/${encodeURIComponent(slug)}/reviews?page=${page}`),
    placeholderData: keepPreviousData,
  });
}

export function useHome() {
  return useQuery({ queryKey: ['catalog', 'home'], queryFn: () => api<HomeResponse>('/home'), staleTime: 60_000 });
}

export function useProductsByIds(ids: string[]) {
  const key = ids.join(',');
  return useQuery({
    queryKey: ['catalog', 'by-ids', key],
    queryFn: () => api<{ products: ProductCardDTO[] }>(`/products/by-ids?ids=${key}`).then((r) => r.products),
    enabled: ids.length > 0,
    staleTime: 60_000,
  });
}

export function useRecommended(viewedIds: string[]) {
  const key = viewedIds.slice(0, 12).join(',');
  return useQuery({
    queryKey: ['catalog', 'recommended', key],
    queryFn: () => api<{ products: ProductCardDTO[] }>(`/products/recommended?viewed=${key}`).then((r) => r.products),
    staleTime: 60_000,
  });
}

export function useSuggest(q: string) {
  const term = q.trim();
  return useQuery({
    queryKey: ['catalog', 'suggest', term.toLowerCase()],
    queryFn: ({ signal }) => api<SuggestResponse>(`/products/suggest?q=${encodeURIComponent(term)}`, { signal }),
    enabled: term.length >= 2,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

/** Returns a copy of `search` with `key` set (or removed when value is empty) and page reset. */
export function withParam(search: URLSearchParams, key: string, value: string | null | undefined): URLSearchParams {
  const next = new URLSearchParams(search);
  if (value === null || value === undefined || value === '') next.delete(key);
  else next.set(key, value);
  if (key !== 'page') next.delete('page');
  return next;
}

export function toggleCsv(search: URLSearchParams, key: string, value: string): URLSearchParams {
  const current = (search.get(key) ?? '').split(',').filter(Boolean);
  const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
  return withParam(search, key, next.join(','));
}
