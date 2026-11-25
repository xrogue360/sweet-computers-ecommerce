import { useEffect } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { ChevronLeft, ChevronRight, PackageSearch, SlidersHorizontal } from 'lucide-react';
import { SORTS, SORT_LABELS, type SortKey } from '@shared/catalog';
import { Breadcrumbs } from '@/components/shared/Breadcrumbs';
import { ActiveFilters, Filters } from '@/components/listing/Filters';
import { ProductGrid } from '@/components/product/ProductCard';
import { Button } from '@/components/ui/button';
import { Alert, EmptyState, Skeleton } from '@/components/ui/misc';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { useCategories } from '@/hooks/useStore';
import { useDocumentMeta } from '@/hooks/useDocumentMeta';
import { useRecentSearches } from '@/hooks/useLocalList';
import { ApiError } from '@/lib/api';
import { useProductList, withParam } from '@/lib/catalog';
import NotFound from './NotFound';

function Pagination({ page, pageCount }: { page: number; pageCount: number }) {
  const [params] = useSearchParams();
  if (pageCount <= 1) return null;
  const href = (p: number) => `?${withParam(params, 'page', p === 1 ? null : String(p)).toString()}`;
  const pages = [...new Set([1, page - 1, page, page + 1, pageCount].filter((p) => p >= 1 && p <= pageCount))].sort((a, b) => a - b);
  return (
    <nav aria-label="Pagination" className="mt-10 flex items-center justify-center gap-1">
      {page > 1 && (
        <Button variant="outline" size="icon" asChild>
          <Link to={href(page - 1)} aria-label="Previous page"><ChevronLeft /></Link>
        </Button>
      )}
      {pages.map((p, i) => (
        <span key={p} className="flex items-center gap-1">
          {i > 0 && p - pages[i - 1]! > 1 && <span className="px-1 text-muted-foreground">…</span>}
          <Button variant={p === page ? 'default' : 'outline'} size="icon" asChild>
            <Link to={href(p)} aria-current={p === page ? 'page' : undefined} aria-label={`Page ${p}`}>{p}</Link>
          </Button>
        </span>
      ))}
      {page < pageCount && (
        <Button variant="outline" size="icon" asChild>
          <Link to={href(page + 1)} aria-label="Next page"><ChevronRight /></Link>
        </Button>
      )}
    </nav>
  );
}

/** Product listing for /shop, /search?q= and /category/:slug — every filter lives in the URL. */
export default function Shop({ mode }: { mode: 'shop' | 'search' | 'category' }) {
  const { slug } = useParams();
  const [params, setParams] = useSearchParams();
  const { data: tree } = useCategories();
  const q = params.get('q') ?? '';
  const list = useProductList(params.toString(), mode === 'category' ? slug : undefined);
  const data = list.data;
  const recent = useRecentSearches();

  useEffect(() => {
    if (mode === 'search' && q) recent.add(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, q]);
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [params.get('page')]); // eslint-disable-line react-hooks/exhaustive-deps

  const title = mode === 'category' ? data?.category?.name ?? '' : mode === 'search' ? (q ? `Results for “${q}”` : 'Search') : 'All products';
  useDocumentMeta({
    title: mode === 'category' ? data?.category?.name : mode === 'search' ? `Search: ${q}` : 'Shop all products',
    description: data?.category?.description ?? undefined,
    noindex: mode === 'search',
  });

  if (list.error instanceof ApiError && list.error.status === 404) return <NotFound />;

  const sort = (params.get('sort') as SortKey | null) ?? data?.sort ?? 'popular';
  const sortOptions = SORTS.filter((s) => s !== 'relevance' || q);
  const filters = data && (
    <Filters facets={data.facets} categoryTree={mode === 'category' || mode === 'shop' ? tree : undefined} currentCategory={slug} />
  );

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:py-8">
      {mode === 'category' && data?.category && (
        <Breadcrumbs items={data.category.breadcrumbs.map((b) => ({ name: b.name, href: `/category/${b.slug}` }))} />
      )}
      <div className="mt-3 flex flex-col gap-1">
        {title ? <h1 className="text-2xl font-bold tracking-tight text-navy dark:text-white sm:text-3xl">{title}</h1> : <Skeleton className="h-9 w-56" />}
        {mode === 'category' && data?.category?.description && <p className="max-w-3xl text-muted-foreground">{data.category.description}</p>}
        {data?.correctedQuery && (
          <p className="text-sm">
            No exact matches for “{q}”. Showing results for <strong>“{data.correctedQuery}”</strong>.
          </p>
        )}
      </div>

      <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-[250px_minmax(0,1fr)]">
        <aside className="hidden lg:block" aria-label="Filters">
          {filters ?? <Skeleton className="h-96" />}
        </aside>

        <section aria-label="Products" aria-busy={list.isFetching}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {data ? `${data.total.toLocaleString('en-NG')} ${data.total === 1 ? 'product' : 'products'}` : ' '}
            </p>
            <div className="flex items-center gap-2">
              <Sheet>
                <SheetTrigger asChild>
                  <Button variant="outline" size="sm" className="lg:hidden">
                    <SlidersHorizontal /> Filters
                  </Button>
                </SheetTrigger>
                <SheetContent title="Filters" side="left">
                  <div className="p-4">{filters}</div>
                </SheetContent>
              </Sheet>
              <label className="flex items-center gap-2 text-sm">
                <span className="hidden sm:inline">Sort by</span>
                <select
                  value={sort}
                  onChange={(e) => setParams(withParam(params, 'sort', e.target.value))}
                  className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                  aria-label="Sort products"
                >
                  {sortOptions.map((s) => (
                    <option key={s} value={s}>{SORT_LABELS[s]}</option>
                  ))}
                </select>
              </label>
            </div>
          </div>
          <div className="mb-4"><ActiveFilters facets={data?.facets} /></div>

          {list.isError && !(list.error instanceof ApiError && list.error.status === 404) ? (
            <Alert variant="error">{list.error.message}</Alert>
          ) : list.isPending ? (
            <ProductGrid loading skeletons={12} className="xl:grid-cols-3" />
          ) : data && data.products.length === 0 ? (
            <EmptyState icon={PackageSearch} title={mode === 'search' && q ? `No products found for “${q}”` : 'No products match these filters'}>
              {params.toString() && mode !== 'search' ? 'Try removing a filter or two.' : 'Check the spelling or try a more general term.'}
              {mode === 'search' && tree && (
                <span className="mt-3 flex flex-wrap justify-center gap-2">
                  {tree.slice(0, 6).map((c) => (
                    <Link key={c.id} to={`/category/${c.slug}`} className="rounded-full border px-3 py-1 text-xs hover:border-primary hover:text-primary">{c.name}</Link>
                  ))}
                </span>
              )}
            </EmptyState>
          ) : (
            <div className={list.isPlaceholderData ? 'opacity-60 transition-opacity' : undefined}>
              <ProductGrid products={data?.products} className="xl:grid-cols-3" />
            </div>
          )}
          {data && <Pagination page={data.page} pageCount={data.pageCount} />}
        </section>
      </div>
    </div>
  );
}
