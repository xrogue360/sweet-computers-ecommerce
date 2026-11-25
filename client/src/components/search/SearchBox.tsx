import { useEffect, useId, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Clock, Loader2, Search, Tag, X } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { optimizedImage } from '@shared/catalog';
import { useMe } from '@/hooks/useAuth';
import { useRecentSearches } from '@/hooks/useLocalList';
import { api } from '@/lib/api';
import { useSuggest } from '@/lib/catalog';
import { cn, formatNaira } from '@/lib/utils';

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

interface Option {
  id: string;
  kind: 'product' | 'category' | 'brand' | 'recent' | 'search';
  label: string;
  href: string;
  meta?: string;
  image?: string | null;
}

/** Accessible combobox with instant suggestions (products, categories, brands) and recent searches. */
export function SearchBox({ className, autoFocus = false }: { className?: string; autoFocus?: boolean }) {
  const navigate = useNavigate();
  const location = useLocation();
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const initialQ = location.pathname === '/search' ? new URLSearchParams(location.search).get('q') ?? '' : '';
  const [q, setQ] = useState(initialQ);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const debounced = useDebounced(q, 200);
  const suggest = useSuggest(debounced);
  const local = useRecentSearches();
  const { data: me } = useMe();
  const qc = useQueryClient();
  const history = useQuery({
    queryKey: ['search-history'],
    queryFn: () => api<{ queries: string[] }>('/search/history').then((r) => r.queries),
    enabled: Boolean(me) && open && !q.trim(),
    staleTime: 30_000,
  });
  const clearHistory = useMutation({
    mutationFn: () => api('/search/history', { method: 'DELETE' }),
    onSuccess: () => qc.setQueryData(['search-history'], []),
  });

  useEffect(() => setQ(initialQ), [initialQ]);

  const recent = me ? history.data ?? [] : local.queries;
  const options: Option[] = [];
  if (!q.trim()) {
    recent.slice(0, 6).forEach((r, i) => options.push({ id: `r${i}`, kind: 'recent', label: r, href: `/search?q=${encodeURIComponent(r)}` }));
  } else {
    options.push({ id: 'all', kind: 'search', label: `Search for “${q.trim()}”`, href: `/search?q=${encodeURIComponent(q.trim())}` });
    const s = debounced.trim().length >= 2 ? suggest.data : undefined;
    s?.products.forEach((p) =>
      options.push({ id: `p-${p.slug}`, kind: 'product', label: p.title, href: `/product/${p.slug}`, meta: formatNaira(p.price), image: p.image?.url ?? null }),
    );
    s?.categories.forEach((c) => options.push({ id: `c-${c.slug}`, kind: 'category', label: c.name, href: `/category/${c.slug}`, meta: 'Category' }));
    s?.brands.forEach((b) => options.push({ id: `b-${b.slug}`, kind: 'brand', label: b.name, href: `/shop?brand=${b.slug}`, meta: 'Brand' }));
  }

  const go = (href: string, query?: string) => {
    if (query) local.add(query);
    setOpen(false);
    setActive(-1);
    inputRef.current?.blur();
    navigate(href);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, options.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, -1));
    } else if (e.key === 'Escape') {
      setOpen(false);
      setActive(-1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const opt = options[active];
      if (opt) go(opt.href, opt.kind === 'recent' || opt.kind === 'search' ? (opt.kind === 'recent' ? opt.label : q.trim()) : undefined);
      else if (q.trim()) go(`/search?q=${encodeURIComponent(q.trim())}`, q.trim());
    }
  };

  const showList = open && options.length > 0;
  const correction = q.trim() && suggest.data?.correctedQuery;

  return (
    <div className={cn('relative', className)}>
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim()) go(`/search?q=${encodeURIComponent(q.trim())}`, q.trim());
        }}
      >
        <label htmlFor={`${listId}-input`} className="sr-only">Search products</label>
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <input
          ref={inputRef}
          id={`${listId}-input`}
          type="search"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 && options[active] ? `${listId}-${options[active]!.id}` : undefined}
          autoComplete="off"
          autoFocus={autoFocus}
          enterKeyHint="search"
          placeholder="Search laptops, routers, SKUs…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={onKeyDown}
          className="h-10 w-full rounded-full border border-input bg-muted/50 pl-9 pr-9 text-sm outline-none transition-colors focus:border-ring focus:bg-background focus:ring-2 focus:ring-ring/30 [&::-webkit-search-cancel-button]:hidden"
        />
        {suggest.isFetching && q.trim().length >= 2 ? (
          <Loader2 className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" aria-hidden />
        ) : (
          q && (
            <button type="button" onClick={() => { setQ(''); inputRef.current?.focus(); }} className="absolute right-2 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-full hover:bg-muted" aria-label="Clear search">
              <X className="size-4" />
            </button>
          )
        )}
      </form>

      {showList && (
        <div className="absolute inset-x-0 top-full z-50 mt-2 overflow-hidden rounded-xl border bg-card shadow-2xl">
          {correction && <p className="border-b px-3 py-2 text-xs text-muted-foreground">Showing suggestions for “{correction}”</p>}
          {!q.trim() && (
            <div className="flex items-center justify-between px-3 pt-2 text-xs text-muted-foreground">
              <span>Recent searches</span>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => (me ? clearHistory.mutate() : local.clear())} className="font-medium text-primary hover:underline">
                Clear
              </button>
            </div>
          )}
          <ul id={listId} role="listbox" aria-label="Search suggestions" className="max-h-[60vh] overflow-y-auto py-1">
            {options.map((o, i) => (
              <li
                key={o.id}
                id={`${listId}-${o.id}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => go(o.href, o.kind === 'recent' ? o.label : o.kind === 'search' ? q.trim() : undefined)}
                onMouseEnter={() => setActive(i)}
                className={cn('flex cursor-pointer items-center gap-3 px-3 py-2 text-sm', i === active && 'bg-muted')}
              >
                {o.kind === 'product' ? (
                  o.image ? (
                    <img src={optimizedImage(o.image, 80)} alt="" className="size-9 shrink-0 rounded border bg-white object-contain" />
                  ) : (
                    <span className="grid size-9 shrink-0 place-items-center rounded border bg-secondary"><Search className="size-4 text-primary/50" /></span>
                  )
                ) : o.kind === 'recent' ? (
                  <Clock className="size-4 shrink-0 text-muted-foreground" />
                ) : o.kind === 'search' ? (
                  <Search className="size-4 shrink-0 text-primary" />
                ) : (
                  <Tag className="size-4 shrink-0 text-muted-foreground" />
                )}
                <span className={cn('line-clamp-1 flex-1', o.kind === 'search' && 'font-medium')}>{o.label}</span>
                {o.meta && <span className="shrink-0 text-xs text-muted-foreground">{o.meta}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
