import { Link } from 'react-router';
import { ArrowRight } from 'lucide-react';
import type { ProductCardDTO } from '@shared/catalog';
import { ProductCard, ProductCardSkeleton } from './ProductCard';

/** Horizontal product row: swipeable on phones, grid on large screens. */
export function ProductShelf({
  title,
  products,
  loading = false,
  viewAllHref,
  id,
}: {
  title: string;
  products?: ProductCardDTO[];
  loading?: boolean;
  viewAllHref?: string | null;
  id?: string;
}) {
  if (!loading && !products?.length) return null;
  const headingId = `${id ?? title.replace(/\W+/g, '-').toLowerCase()}-heading`;
  return (
    <section aria-labelledby={headingId} className="mx-auto max-w-7xl px-4 py-8 sm:py-10">
      <div className="mb-5 flex items-end justify-between gap-4">
        <h2 id={headingId} className="text-xl font-bold tracking-tight text-navy dark:text-white sm:text-2xl">{title}</h2>
        {viewAllHref && (
          <Link to={viewAllHref} className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-primary hover:underline">
            View all <ArrowRight className="size-4" />
          </Link>
        )}
      </div>
      <ul className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:gap-4 lg:mx-0 lg:grid lg:grid-cols-4 lg:overflow-visible lg:px-0">
        {loading
          ? Array.from({ length: 4 }, (_, i) => (
              <li key={i} className="w-[46%] shrink-0 snap-start sm:w-[31%] lg:w-auto">
                <ProductCardSkeleton />
              </li>
            ))
          : products!.slice(0, 8).map((p) => (
              <li key={p.id} className="relative w-[46%] shrink-0 snap-start sm:w-[31%] lg:w-auto">
                <ProductCard product={p} />
              </li>
            ))}
      </ul>
    </section>
  );
}
