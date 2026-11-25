import { useCallback, useSyncExternalStore } from 'react';

/**
 * Tiny localStorage-backed id lists shared across components and tabs (recently viewed,
 * compare, recent searches). Per-browser conveniences only — nothing here is business data.
 */
function createStore(key: string, max: number) {
  const listeners = new Set<() => void>();
  let cache: string[] | null = null;
  const read = (): string[] => {
    if (cache) return cache;
    try {
      const v = JSON.parse(localStorage.getItem(key) ?? '[]') as unknown;
      cache = Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, max) : [];
    } catch {
      cache = [];
    }
    return cache;
  };
  const write = (next: string[]) => {
    cache = next.slice(0, max);
    try {
      localStorage.setItem(key, JSON.stringify(cache));
    } catch {
      /* storage full or blocked — keep in memory */
    }
    listeners.forEach((l) => l());
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (e) => {
      if (e.key === key) {
        cache = null;
        listeners.forEach((l) => l());
      }
    });
  }
  return {
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    get: read,
    write,
  };
}

const stores = {
  recentlyViewed: createStore('sc-recently-viewed', 16),
  compare: createStore('sc-compare', 4),
  recentSearches: createStore('sc-recent-searches', 8),
};

export const COMPARE_MAX = 4;

function useStore(name: keyof typeof stores) {
  const s = stores[name];
  return useSyncExternalStore(s.subscribe, s.get, () => []);
}

export function useRecentlyViewed() {
  const ids = useStore('recentlyViewed');
  const add = useCallback((id: string) => {
    const s = stores.recentlyViewed;
    s.write([id, ...s.get().filter((x) => x !== id)]);
  }, []);
  return { ids, add };
}

export function useCompare() {
  const ids = useStore('compare');
  const toggle = useCallback((id: string): 'added' | 'removed' | 'full' => {
    const s = stores.compare;
    const cur = s.get();
    if (cur.includes(id)) {
      s.write(cur.filter((x) => x !== id));
      return 'removed';
    }
    if (cur.length >= COMPARE_MAX) return 'full';
    s.write([...cur, id]);
    return 'added';
  }, []);
  const clear = useCallback(() => stores.compare.write([]), []);
  return { ids, toggle, clear, has: (id: string) => ids.includes(id) };
}

export function useRecentSearches() {
  const queries = useStore('recentSearches');
  const add = useCallback((q: string) => {
    const t = q.trim();
    if (!t) return;
    const s = stores.recentSearches;
    s.write([t, ...s.get().filter((x) => x.toLowerCase() !== t.toLowerCase())]);
  }, []);
  const clear = useCallback(() => stores.recentSearches.write([]), []);
  return { queries, add, clear };
}
