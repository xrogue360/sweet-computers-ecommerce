import { Link } from 'react-router';
import { ArrowRight } from 'lucide-react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Alert, Skeleton } from '@/components/ui/misc';
import { useProduct } from '@/lib/catalog';
import { Price, ProductImage, Stars, StockBadge } from './ProductBits';
import { VariantPicker, useVariantSelection } from './Variants';
import { AddToCartButton } from './CartControls';

export function QuickView({ slug, open, onOpenChange }: { slug: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { data: p, isPending, isError, error } = useProduct(slug);
  const { selection, variant, pick } = useVariantSelection(p);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={p ? `Quick view: ${p.title}` : 'Quick view'}>
        {isPending ? (
          <div className="grid gap-6 sm:grid-cols-2">
            <Skeleton className="aspect-square" />
            <div className="space-y-3">
              <Skeleton className="h-6 w-3/4" />
              <Skeleton className="h-8 w-1/3" />
              <Skeleton className="h-20 w-full" />
            </div>
          </div>
        ) : isError ? (
          <Alert variant="error">{error.message}</Alert>
        ) : (
          <div className="grid gap-6 sm:grid-cols-2">
            <ProductImage image={p.images[0] ?? null} categorySlug={p.primaryCategory?.slug} title={p.title} className="rounded-lg border" eager />
            <div className="space-y-4">
              <div>
                {p.brand && <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{p.brand.name}</p>}
                <h2 className="text-xl font-bold leading-tight">{p.title}</h2>
                {p.rating.count > 0 && <div className="mt-1"><Stars value={p.rating.average} count={p.rating.count} /></div>}
              </div>
              <div className="space-y-1">
                <Price price={variant?.price ?? p.price} compareAt={variant ? variant.compareAtPrice : p.compareAtPrice} size="lg" />
                <StockBadge stock={variant?.stock ?? p.stock} />
              </div>
              {p.shortDescription && <p className="text-sm text-muted-foreground">{p.shortDescription}</p>}
              <VariantPicker product={p} selection={selection} onPick={pick} />
              {(variant?.stock ?? p.stock).status !== 'out_of_stock' && (!p.hasVariants || variant) && (
                <AddToCartButton productId={p.id} variantId={variant?.id} title={p.title} size="lg" className="w-full" />
              )}
              <Button asChild className="w-full" size="lg" variant="outline">
                <Link to={`/product/${p.slug}${variant ? `?variant=${encodeURIComponent(variant.sku)}` : ''}`} onClick={() => onOpenChange(false)}>
                  View full details <ArrowRight />
                </Link>
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
