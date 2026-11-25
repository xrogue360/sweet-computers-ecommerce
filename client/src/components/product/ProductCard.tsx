import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Eye, GitCompareArrows } from 'lucide-react';
import { toast } from 'sonner';
import { CONDITION_LABELS, type ProductCardDTO } from '@shared/catalog';
import { Price, ProductImage, Stars, StockBadge } from './ProductBits';
import { QuickView } from './QuickView';
import { AddToCartButton, WishlistButton } from './CartControls';
import { Button } from '@/components/ui/button';
import { Badge, Skeleton } from '@/components/ui/misc';
import { COMPARE_MAX, useCompare } from '@/hooks/useLocalList';
import { cn } from '@/lib/utils';

export function useCompareToggle() {
  const compare = useCompare();
  const navigate = useNavigate();
  return {
    ...compare,
    toggleWithToast: (p: { id: string; title: string }) => {
      const r = compare.toggle(p.id);
      if (r === 'full') toast.error(`You can compare up to ${COMPARE_MAX} products. Remove one first.`);
      else if (r === 'added') toast.success('Added to comparison', { action: { label: 'Compare', onClick: () => navigate('/compare') } });
    },
  };
}

/**
 * Product card: wishlist, quick view and compare in the corner; add-to-cart for simple in-stock
 * items, or "Choose options" for products with variants (which need a selection first).
 */
export function ProductCard({ product: p, priority = false }: { product: ProductCardDTO; priority?: boolean }) {
  const [quick, setQuick] = useState(false);
  const compare = useCompareToggle();
  const inCompare = compare.has(p.id);
  const href = `/product/${p.slug}`;

  return (
    <article className="group relative flex h-full flex-col overflow-hidden rounded-xl border bg-card transition-shadow hover:shadow-lg">
      <div className="relative">
        <Link to={href} tabIndex={-1} aria-hidden className="block overflow-hidden">
          <ProductImage
            image={p.image}
            categorySlug={p.primaryCategory?.slug}
            title={p.title}
            eager={priority}
            className="transition-transform duration-300 group-hover:scale-[1.03]"
          />
        </Link>
        <div className="pointer-events-none absolute left-2 top-2 flex flex-col items-start gap-1">
          {p.discountPercent > 0 && <Badge className="bg-destructive text-white">-{p.discountPercent}%</Badge>}
          {p.condition !== 'NEW' && <Badge variant="navy">{CONDITION_LABELS[p.condition]}</Badge>}
          {p.type === 'DIGITAL' && <Badge variant="default">Digital</Badge>}
        </div>
        <WishlistButton productId={p.id} title={p.title} className="absolute right-2 top-2 z-10" />
        <div className="absolute right-2 top-12 z-10 flex flex-col gap-1.5 opacity-100 transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
          <button
            type="button"
            onClick={() => setQuick(true)}
            className="grid size-9 place-items-center rounded-full border bg-background/95 shadow-sm hover:text-primary"
            aria-label={`Quick view: ${p.title}`}
          >
            <Eye className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => compare.toggleWithToast(p)}
            aria-pressed={inCompare}
            className={cn('grid size-9 place-items-center rounded-full border bg-background/95 shadow-sm hover:text-primary', inCompare && 'border-primary text-primary')}
            aria-label={inCompare ? `Remove ${p.title} from comparison` : `Compare ${p.title}`}
          >
            <GitCompareArrows className="size-4" />
          </button>
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-3 sm:p-4">
        {p.brand && <p className="truncate text-xs font-medium uppercase tracking-wide text-muted-foreground">{p.brand.name}</p>}
        <h3 className="line-clamp-2 text-sm font-semibold leading-snug sm:text-[15px]">
          <Link to={href} className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none">
            {p.title}
          </Link>
        </h3>
        {p.rating.count > 0 && <Stars value={p.rating.average} count={p.rating.count} />}
        <div className="mt-auto space-y-1 pt-1">
          <Price price={p.price} compareAt={p.compareAtPrice} from={p.hasVariants} />
          <StockBadge stock={p.stock} />
        </div>
        <div className="relative z-10 pt-2">
          {p.stock.status === 'out_of_stock' ? (
            <Button variant="outline" size="sm" className="w-full" disabled>Out of stock</Button>
          ) : p.hasVariants ? (
            <Button variant="outline" size="sm" className="w-full" asChild>
              <Link to={href}>Choose options</Link>
            </Button>
          ) : (
            <AddToCartButton productId={p.id} title={p.title} size="sm" className="w-full" aria-label={`Add ${p.title} to cart`} />
          )}
        </div>
      </div>
      {quick && <QuickView slug={p.slug} open={quick} onOpenChange={setQuick} />}
    </article>
  );
}

export function ProductCardSkeleton() {
  return (
    <div className="overflow-hidden rounded-xl border bg-card" aria-hidden>
      <Skeleton className="aspect-square rounded-none" />
      <div className="space-y-2 p-4">
        <Skeleton className="h-3 w-16" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-5 w-24" />
      </div>
    </div>
  );
}

export function ProductGrid({ products, loading, skeletons = 8, className }: { products?: ProductCardDTO[]; loading?: boolean; skeletons?: number; className?: string }) {
  return (
    <ul className={cn('grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4', className)}>
      {loading
        ? Array.from({ length: skeletons }, (_, i) => (
            <li key={i}>
              <ProductCardSkeleton />
            </li>
          ))
        : products?.map((p, i) => (
            <li key={p.id} className="relative">
              <ProductCard product={p} priority={i < 4} />
            </li>
          ))}
    </ul>
  );
}
