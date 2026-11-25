import { Link } from 'react-router';
import { useQueries } from '@tanstack/react-query';
import { GitCompareArrows, X } from 'lucide-react';
import { CONDITION_LABELS, type ProductDetailDTO } from '@shared/catalog';
import { Price, ProductImage, Stars, StockBadge } from '@/components/product/ProductBits';
import { Button } from '@/components/ui/button';
import { EmptyState, Skeleton } from '@/components/ui/misc';
import { useCompare } from '@/hooks/useLocalList';
import { useDocumentMeta } from '@/hooks/useDocumentMeta';
import { useProductsByIds } from '@/lib/catalog';
import { api } from '@/lib/api';

/** Side-by-side comparison of up to 4 products (selection stored in this browser). */
export default function Compare() {
  useDocumentMeta({ title: 'Compare products', noindex: true });
  const { ids, toggle, clear } = useCompare();
  const cards = useProductsByIds(ids);
  const details = useQueries({
    queries: (cards.data ?? []).map((c) => ({
      queryKey: ['catalog', 'product', c.slug],
      queryFn: () => api<{ product: ProductDetailDTO }>(`/products/${encodeURIComponent(c.slug)}`).then((r) => r.product),
      staleTime: 30_000,
    })),
  });
  const products = details.map((d) => d.data).filter((d): d is ProductDetailDTO => Boolean(d));

  if (!ids.length) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12">
        <EmptyState icon={GitCompareArrows} title="Nothing to compare yet">
          Use the compare button on any product to add it here (up to 4).
          <span className="mt-4 block"><Button asChild><Link to="/shop">Browse products</Link></Button></span>
        </EmptyState>
      </div>
    );
  }
  if (cards.isPending || details.some((d) => d.isPending)) {
    return <div className="mx-auto max-w-7xl px-4 py-10"><Skeleton className="h-96" /></div>;
  }

  // Union of spec/attribute labels across products.
  const specKey = (g: string, l: string) => `${g}::${l}`;
  const labels = new Map<string, { group: string; label: string }>();
  for (const p of products) {
    for (const s of p.specifications) labels.set(specKey(s.group, s.label), { group: s.group, label: s.label });
    for (const a of p.attributes) labels.set(specKey('Key features', a.name), { group: 'Key features', label: a.name });
  }
  const value = (p: ProductDetailDTO, k: string) => {
    const { group, label } = labels.get(k)!;
    return (
      p.specifications.find((s) => s.group === group && s.label === label)?.value ??
      (group === 'Key features' ? p.attributes.find((a) => a.name === label)?.value : undefined) ??
      '—'
    );
  };

  const rows: { label: string; render: (p: ProductDetailDTO) => React.ReactNode }[] = [
    { label: 'Price', render: (p) => <Price price={p.price} compareAt={p.compareAtPrice} from={p.hasVariants} /> },
    { label: 'Availability', render: (p) => <StockBadge stock={p.stock} /> },
    { label: 'Rating', render: (p) => (p.rating.count ? <Stars value={p.rating.average} count={p.rating.count} /> : 'No reviews yet') },
    { label: 'Brand', render: (p) => p.brand?.name ?? '—' },
    { label: 'Condition', render: (p) => CONDITION_LABELS[p.condition] },
    { label: 'Warranty', render: (p) => p.warranty ?? '—' },
    ...[...labels.keys()].map((k) => ({ label: labels.get(k)!.label, render: (p: ProductDetailDTO) => value(p, k) })),
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <div className="mb-6 flex items-center justify-between gap-4">
        <h1 className="text-2xl font-bold text-navy dark:text-white sm:text-3xl">Compare products</h1>
        <Button variant="outline" size="sm" onClick={clear}>Clear all</Button>
      </div>
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[640px] table-fixed text-sm">
          <caption className="sr-only">Product comparison</caption>
          <thead>
            <tr>
              <th scope="col" className="w-36 bg-muted/40 p-3 text-left align-bottom sm:w-44"><span className="sr-only">Feature</span></th>
              {products.map((p) => (
                <th key={p.id} scope="col" className="p-3 text-left align-top font-normal">
                  <div className="relative space-y-2">
                    <button type="button" onClick={() => toggle(p.id)} className="absolute right-0 top-0 z-10 grid size-8 place-items-center rounded-full border bg-background" aria-label={`Remove ${p.title}`}>
                      <X className="size-4" />
                    </button>
                    <ProductImage image={p.images[0] ?? null} categorySlug={p.primaryCategory?.slug} title={p.title} className="rounded-lg border" />
                    <Link to={`/product/${p.slug}`} className="line-clamp-3 font-semibold hover:text-primary">{p.title}</Link>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t">
                <th scope="row" className="bg-muted/40 p-3 text-left font-medium text-muted-foreground">{r.label}</th>
                {products.map((p) => (
                  <td key={p.id} className="p-3 align-top">{r.render(p)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
