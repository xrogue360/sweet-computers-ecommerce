import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { Check, GitCompareArrows, MessageCircle, Share2, ShieldCheck, Star, Truck, Zap } from 'lucide-react';
import { AddToCartButton, QuantityStepper, WishlistButton } from '@/components/product/CartControls';
import { ReportReviewButton, ReviewForm, StockAlertForm } from '@/components/product/Engage';
import { toast } from 'sonner';
import { CONDITION_LABELS, type ProductDetailDTO } from '@shared/catalog';
import { Breadcrumbs } from '@/components/shared/Breadcrumbs';
import { Gallery } from '@/components/product/Gallery';
import { Price, Stars, StockBadge } from '@/components/product/ProductBits';
import { useCompareToggle } from '@/components/product/ProductCard';
import { ProductShelf } from '@/components/product/ProductShelf';
import { VariantPicker, optionLabel, useVariantSelection } from '@/components/product/Variants';
import { Button } from '@/components/ui/button';
import { Alert, Badge, Card, EmptyState, Skeleton } from '@/components/ui/misc';
import { useDocumentMeta } from '@/hooks/useDocumentMeta';
import { useRecentlyViewed } from '@/hooks/useLocalList';
import { useSettings } from '@/hooks/useStore';
import { ApiError } from '@/lib/api';
import { useProduct, useRelated, useReviews } from '@/lib/catalog';
import { cn, whatsappLink } from '@/lib/utils';
import NotFound from './NotFound';

function ShareButton({ title }: { title: string }) {
  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      toast.success('Link copied to clipboard');
    } catch (err) {
      if ((err as Error).name !== 'AbortError') toast.error('Could not share this page');
    }
  };
  return (
    <Button variant="outline" size="sm" onClick={share}>
      <Share2 /> Share
    </Button>
  );
}

function SpecsTable({ product }: { product: ProductDetailDTO }) {
  const rows = [
    ...product.specifications,
    ...product.attributes
      .filter((a) => !product.specifications.some((s) => s.label.toLowerCase() === a.name.toLowerCase()))
      .map((a) => ({ group: 'Key features', label: a.name, value: a.value })),
    ...(product.warranty ? [{ group: 'General', label: 'Warranty', value: product.warranty }] : []),
    { group: 'General', label: 'Condition', value: CONDITION_LABELS[product.condition] },
    ...(product.weightKg ? [{ group: 'General', label: 'Weight', value: `${product.weightKg} kg` }] : []),
    ...(product.dimensionsCm
      ? [{ group: 'General', label: 'Dimensions (L × W × H)', value: `${product.dimensionsCm.length} × ${product.dimensionsCm.width} × ${product.dimensionsCm.height} cm` }]
      : []),
    { group: 'General', label: 'SKU', value: product.sku },
  ];
  const groups = [...new Set(rows.map((r) => r.group))];
  return (
    <div className="space-y-6">
      {groups.map((g) => (
        <div key={g}>
          <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{g}</h3>
          <dl className="divide-y rounded-lg border">
            {rows
              .filter((r) => r.group === g)
              .map((r, i) => (
                <div key={i} className="grid grid-cols-[minmax(120px,40%)_1fr] gap-4 px-4 py-2.5 text-sm odd:bg-muted/40">
                  <dt className="text-muted-foreground">{r.label}</dt>
                  <dd className="font-medium">{r.value}</dd>
                </div>
              ))}
          </dl>
        </div>
      ))}
    </div>
  );
}

function Reviews({ slug, rating }: { slug: string; rating: { average: number; count: number } }) {
  const [page, setPage] = useState(1);
  const { data, isPending } = useReviews(slug, page);
  if (isPending) return <Skeleton className="h-40" />;
  if (!data || data.summary.count === 0) {
    return (
      <EmptyState icon={Star} title="No reviews yet">
        Be the first to share your experience with this product.
      </EmptyState>
    );
  }
  const { summary } = data;
  return (
    <div className="grid gap-8 md:grid-cols-[260px_1fr]">
      <div>
        <p className="text-4xl font-bold">
          {summary.average.toFixed(1)}
          <span className="ml-1 text-base font-medium text-muted-foreground">out of 5</span>
        </p>
        <Stars value={rating.average} count={summary.count} size="md" />
        <ul className="mt-4 space-y-1.5">
          {([5, 4, 3, 2, 1] as const).map((r) => {
            const n = summary.distribution[r];
            const pct = summary.count ? (n / summary.count) * 100 : 0;
            return (
              <li key={r} className="flex items-center gap-2 text-xs">
                <span className="w-6" aria-hidden>{r}★</span>
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <span className="block h-full rounded-full bg-amber-400" style={{ width: `${pct}%` }} />
                </span>
                <span className="w-6 text-right text-muted-foreground" aria-hidden>{n}</span>
                <span className="sr-only">{`${r} stars: ${n} ${n === 1 ? 'review' : 'reviews'}`}</span>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="space-y-4">
        {data.reviews.map((r) => (
          <Card key={r.id} className="p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Stars value={r.rating} showCount={false} />
              {r.title && <span className="font-semibold">{r.title}</span>}
            </div>
            {r.body && <p className="mt-2 text-sm leading-relaxed">{r.body}</p>}
            <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {r.author} · {new Date(r.createdAt).toLocaleDateString('en-NG', { dateStyle: 'medium' })}
              {r.isVerifiedPurchase && (
                <Badge variant="success"><Check className="mr-0.5 size-3" /> Verified purchase</Badge>
              )}
              <ReportReviewButton reviewId={r.id} />
            </p>
          </Card>
        ))}
        {data.pageCount > 1 && (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Newer</Button>
            <Button variant="outline" size="sm" disabled={page >= data.pageCount} onClick={() => setPage((p) => p + 1)}>Older</Button>
          </div>
        )}
      </div>
    </div>
  );
}

const TABS = ['Description', 'Specifications', 'Reviews'] as const;

export default function ProductPage() {
  const { slug = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const { data: p, isPending, error } = useProduct(slug);
  const related = useRelated(slug);
  const { selection, variant, pick } = useVariantSelection(p, params.get('variant'));
  const viewed = useRecentlyViewed();
  const compare = useCompareToggle();
  const { data: settings } = useSettings();
  const [tab, setTab] = useState<(typeof TABS)[number]>('Description');
  const [qty, setQty] = useState(1);
  useEffect(() => setQty(1), [variant?.id]);

  useDocumentMeta({ title: p?.seo.title, description: p?.seo.description, storeName: settings?.['store.name'] || undefined });
  useEffect(() => {
    if (p) viewed.add(p.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p?.id]);

  // Keep the chosen variant in the URL so it can be shared.
  useEffect(() => {
    if (!variant || params.get('variant') === variant.sku) return;
    const next = new URLSearchParams(params);
    next.set('variant', variant.sku);
    setParams(next, { replace: true, preventScrollReset: true });
  }, [variant?.sku]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error instanceof ApiError && error.status === 404) return <NotFound />;
  if (error) return <div className="mx-auto max-w-7xl px-4 py-10"><Alert variant="error">{error.message}</Alert></div>;
  if (isPending || !p) {
    return (
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-8 lg:grid-cols-2">
        <Skeleton className="aspect-square" />
        <div className="space-y-4">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-9 w-3/4" />
          <Skeleton className="h-10 w-40" />
          <Skeleton className="h-32 w-full" />
        </div>
      </div>
    );
  }

  const images = variant?.imageUrl ? [{ url: variant.imageUrl, alt: `${p.title} — ${variant.name}` }, ...p.images] : p.images;
  const stock = variant?.stock ?? p.stock;
  const wa = settings?.['contact.whatsapp'] ? whatsappLink(settings['contact.whatsapp']) : null;
  const waText = encodeURIComponent(`Hello, I'm interested in ${p.title}${variant ? ` (${variant.name})` : ''} — ${window.location.origin}/product/${p.slug}`);
  const inCompare = compare.has(p.id);
  const canBuy = stock.status !== 'out_of_stock' && (!p.hasVariants || Boolean(variant));
  // Exact counts are only known when stock is low; otherwise the server caps on add.
  const maxQty = stock.available ?? (p.type === 'DIGITAL' ? 5 : 20);

  return (
    <div className="pb-28 lg:pb-10">
      {/* Sticky add-to-cart on phones */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 p-3 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] backdrop-blur lg:hidden">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs text-muted-foreground">{variant?.name ?? p.title}</p>
            <Price price={variant?.price ?? p.price} compareAt={variant ? variant.compareAtPrice : p.compareAtPrice} />
          </div>
          {canBuy ? (
            <AddToCartButton productId={p.id} variantId={variant?.id} quantity={Math.min(qty, maxQty)} title={p.title} aria-label="Add to cart (sticky)" />
          ) : (
            <Button disabled>{p.hasVariants && !variant ? 'Choose an option' : 'Out of stock'}</Button>
          )}
        </div>
      </div>
      <div className="mx-auto max-w-7xl px-4 py-6">
        <Breadcrumbs items={[...p.breadcrumbs.map((b) => ({ name: b.name, href: `/category/${b.slug}` })), { name: p.title }]} />
        <div className="mt-5 grid gap-8 lg:grid-cols-2 lg:gap-12">
          <Gallery images={images} title={p.title} categorySlug={p.primaryCategory?.slug} />

          <div className="space-y-5">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                {p.brand && (
                  <Link to={`/shop?brand=${p.brand.slug}`} className="text-sm font-semibold uppercase tracking-wide text-primary hover:underline">{p.brand.name}</Link>
                )}
                {p.condition !== 'NEW' && <Badge variant="navy">{CONDITION_LABELS[p.condition]}</Badge>}
                {p.type === 'DIGITAL' && <Badge>Digital delivery</Badge>}
              </div>
              <h1 className="text-2xl font-bold leading-tight tracking-tight text-navy dark:text-white sm:text-3xl">{p.title}</h1>
              {p.rating.count > 0 && (
                <button type="button" onClick={() => { setTab('Reviews'); document.getElementById('details')?.scrollIntoView({ behavior: 'smooth' }); }} className="flex items-center gap-2 text-sm hover:underline">
                  <Stars value={p.rating.average} count={p.rating.count} /> <span>{p.rating.average.toFixed(1)} out of 5</span>
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              <Price price={variant?.price ?? p.price} compareAt={variant ? variant.compareAtPrice : p.compareAtPrice} size="lg" from={p.hasVariants && !variant} />
              <StockBadge stock={stock} className="text-sm" />
              {p.promotion && <Badge className="bg-destructive/10 text-destructive">{p.promotion.name}: {p.promotion.label}</Badge>}
            </div>

            {p.shortDescription && <p className="text-muted-foreground">{p.shortDescription}</p>}

            <VariantPicker product={p} selection={selection} onPick={pick} />

            <dl className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/30 p-4 text-sm">
              <div>
                <dt className="text-muted-foreground">SKU</dt>
                <dd className="font-medium">{variant?.sku ?? p.sku}</dd>
              </div>
              {p.warranty && (
                <div>
                  <dt className="text-muted-foreground">Warranty</dt>
                  <dd className="flex items-center gap-1 font-medium"><ShieldCheck className="size-4 text-success" /> {p.warranty}</dd>
                </div>
              )}
              {variant &&
                Object.entries(variant.options).map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-muted-foreground">{optionLabel(k)}</dt>
                    <dd className="font-medium">{v}</dd>
                  </div>
                ))}
            </dl>

            <div id="purchase" className="space-y-3 rounded-xl border p-4">
              {canBuy ? (
                <>
                  <div className="flex flex-wrap items-center gap-3">
                    <QuantityStepper value={Math.min(qty, maxQty)} onChange={setQty} max={maxQty} />
                    <AddToCartButton productId={p.id} variantId={variant?.id} quantity={Math.min(qty, maxQty)} title={p.title} size="lg" className="flex-1" />
                    <WishlistButton productId={p.id} title={p.title} className="size-11" />
                  </div>
                  <AddToCartButton productId={p.id} variantId={variant?.id} quantity={Math.min(qty, maxQty)} title={p.title} size="lg" variant="navy" buyNow className="w-full">
                    <Zap /> Buy now
                  </AddToCartButton>
                </>
              ) : (
                <div className="flex items-center gap-3">
                  <Button size="lg" className="flex-1" disabled>
                    {p.hasVariants && !variant ? 'Choose an option' : 'Out of stock'}
                  </Button>
                  <WishlistButton productId={p.id} title={p.title} className="size-11" />
                </div>
              )}
              {stock.status === 'out_of_stock' && (!p.hasVariants || variant) && (
                <StockAlertForm productId={p.id} variantId={variant?.id} />
              )}
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Truck className="size-3.5" />
                {p.type === 'DIGITAL' ? 'Delivered digitally after your payment is verified.' : 'Delivery fee and time are shown in your cart and at checkout.'}
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {wa && (
                <Button asChild variant="navy">
                  <a href={`${wa}?text=${waText}`} target="_blank" rel="noopener noreferrer">
                    <MessageCircle /> Ask about this product
                  </a>
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => compare.toggleWithToast(p)} aria-pressed={inCompare} className={cn(inCompare && 'border-primary text-primary')}>
                <GitCompareArrows /> {inCompare ? 'In comparison' : 'Compare'}
              </Button>
              <ShareButton title={p.title} />
            </div>
          </div>
        </div>
      </div>

      <section id="details" className="mx-auto mt-6 max-w-7xl scroll-mt-28 px-4">
        <div role="tablist" aria-label="Product information" className="flex gap-1 overflow-x-auto border-b">
          {TABS.map((t) => (
            <button
              key={t}
              role="tab"
              type="button"
              id={`tab-${t}`}
              aria-selected={tab === t}
              aria-controls={`panel-${t}`}
              onClick={() => setTab(t)}
              className={cn('-mb-px whitespace-nowrap border-b-2 px-4 py-3 text-sm font-semibold', tab === t ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}
            >
              {t}
              {t === 'Reviews' && p.rating.count > 0 && ` (${p.rating.count})`}
            </button>
          ))}
        </div>
        <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="py-6">
          {tab === 'Description' && (
            <div className="max-w-3xl space-y-4">
              {p.description ? (
                p.description.split(/\n{2,}/).map((para, i) => <p key={i} className="whitespace-pre-line leading-relaxed">{para}</p>)
              ) : (
                <p className="text-muted-foreground">No description has been added yet.</p>
              )}
              {p.digital && (
                <Card className="space-y-2 p-4 text-sm">
                  <h3 className="font-semibold">Software details</h3>
                  {p.digital.version && <p><span className="text-muted-foreground">Version:</span> {p.digital.version}</p>}
                  {p.digital.requirements && <p className="whitespace-pre-line"><span className="text-muted-foreground">Requirements:</span> {p.digital.requirements}</p>}
                  {p.digital.licenseInfo && <p className="whitespace-pre-line"><span className="text-muted-foreground">Licence:</span> {p.digital.licenseInfo}</p>}
                  <p className="text-muted-foreground">Delivered digitally after your payment is verified.</p>
                </Card>
              )}
              {p.screenshots.length > 0 && (
                <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {p.screenshots.map((s, i) => (
                    <li key={i}><img src={s.url} alt={s.alt ?? `Screenshot ${i + 1}`} loading="lazy" className="rounded-lg border" /></li>
                  ))}
                </ul>
              )}
              {p.videoUrl && (
                <p><a href={p.videoUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-primary hover:underline">Watch product video</a></p>
              )}
            </div>
          )}
          {tab === 'Specifications' && <div className="max-w-3xl"><SpecsTable product={p} /></div>}
          {tab === 'Reviews' && (
            <div className="space-y-6">
              <ReviewForm slug={p.slug} />
              <Reviews slug={p.slug} rating={p.rating} />
            </div>
          )}
        </div>
      </section>

      <ProductShelf title="Related products" products={related.data} loading={related.isPending} id="related" />
    </div>
  );
}
