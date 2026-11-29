import { Link } from 'react-router';
import { BadgeCheck, CreditCard, Headphones, Quote, ShieldCheck, Truck, Wrench } from 'lucide-react';
import type { HomeSectionDTO } from '@shared/catalog';
import { HeroCarousel } from '@/components/home/HeroCarousel';
import { Newsletter } from '@/components/home/Newsletter';
import { iconForCategory, Stars } from '@/components/product/ProductBits';
import { ProductShelf } from '@/components/product/ProductShelf';
import { Card, Skeleton } from '@/components/ui/misc';
import { useCategories, useSettings } from '@/hooks/useStore';
import { useDocumentMeta } from '@/hooks/useDocumentMeta';
import { useRecentlyViewed } from '@/hooks/useLocalList';
import { useHome, useProductsByIds, useRecommended } from '@/lib/catalog';

function ShopByCategory({ title }: { title: string }) {
  const { data: categories, isPending } = useCategories();
  return (
    <section id="categories" aria-labelledby="cat-heading" className="mx-auto max-w-7xl scroll-mt-32 px-4 py-10">
      <div className="mb-6">
        <h2 id="cat-heading" className="text-2xl font-bold tracking-tight text-navy dark:text-white sm:text-3xl">{title}</h2>
        <p className="mt-1 text-muted-foreground">Find exactly what you need, from laptops to networking gear.</p>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4">
        {isPending
          ? Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-36" />)
          : categories?.map((c, i) => {
              const Icon = iconForCategory(c.slug);
              return (
                <div key={c.id} className="sc-fade-up" style={{ animationDelay: `${Math.min(i, 12) * 40}ms` }}>
                  <Link
                    to={`/category/${c.slug}`}
                    className="group flex h-full flex-col justify-between gap-4 rounded-xl border bg-card p-4 transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-lg sm:p-5"
                  >
                    {c.imageUrl ? (
                      <img src={c.imageUrl} alt="" loading="lazy" className="h-16 w-16 rounded-lg object-cover" />
                    ) : (
                      <span className="grid size-12 place-items-center rounded-lg bg-secondary text-primary transition-colors group-hover:bg-primary group-hover:text-white">
                        <Icon className="size-6" aria-hidden />
                      </span>
                    )}
                    <span>
                      <span className="block font-semibold">{c.name}</span>
                      <span className="text-xs text-muted-foreground">{c.children.length} {c.children.length === 1 ? 'subcategory' : 'subcategories'}</span>
                    </span>
                  </Link>
                </div>
              );
            })}
      </div>
    </section>
  );
}

function RecentlyViewed({ title }: { title: string }) {
  const { ids } = useRecentlyViewed();
  const q = useProductsByIds(ids.slice(0, 8));
  if (!ids.length) return null;
  return <ProductShelf title={title} products={q.data} loading={q.isPending} id="recently-viewed" />;
}

function Recommended({ title }: { title: string }) {
  const { ids } = useRecentlyViewed();
  const q = useRecommended(ids);
  return <ProductShelf title={title} products={q.data} loading={q.isPending} id="recommended" />;
}

const WHY_ICONS: Record<string, React.ElementType> = { truck: Truck, shield: ShieldCheck, support: Headphones, payment: CreditCard, genuine: BadgeCheck, repair: Wrench };

function Section({ s }: { s: HomeSectionDTO }) {
  switch (s.kind) {
    case 'categories':
      return <ShopByCategory title={s.title} />;
    case 'products':
      return <ProductShelf title={s.title} products={s.products} viewAllHref={s.viewAllHref} id={s.key} />;
    case 'recently_viewed':
      return <RecentlyViewed title={s.title} />;
    case 'recommended':
      return <Recommended title={s.title} />;
    case 'newsletter':
      return <Newsletter title={s.title} />;
    case 'why_us':
      return (
        <section aria-labelledby="why-heading" className="mx-auto max-w-7xl px-4 py-10">
          <h2 id="why-heading" className="mb-6 text-2xl font-bold tracking-tight text-navy dark:text-white">{s.title}</h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {s.items.map((it, i) => {
              const Icon = (it.icon && WHY_ICONS[it.icon]) || BadgeCheck;
              return (
                <li key={i}>
                  <Card className="h-full p-5">
                    <Icon className="mb-3 size-7 text-primary" aria-hidden />
                    <h3 className="font-semibold">{it.title}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">{it.text}</p>
                  </Card>
                </li>
              );
            })}
          </ul>
        </section>
      );
    case 'brands':
      return (
        <section aria-labelledby="brands-heading" className="mx-auto max-w-7xl px-4 py-10">
          <h2 id="brands-heading" className="mb-6 text-2xl font-bold tracking-tight text-navy dark:text-white">{s.title}</h2>
          <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-7">
            {s.brands.map((b) => (
              <li key={b.slug}>
                {/* White tile in both themes so every logo (including black ones) stays legible. */}
                <Link
                  to={`/shop?brand=${encodeURIComponent(b.slug)}`}
                  aria-label={`Shop ${b.name}`}
                  title={b.name}
                  className="flex h-20 items-center justify-center rounded-xl border bg-white p-3 transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
                >
                  <img src={b.logoUrl} alt={b.name} loading="lazy" decoding="async" className="max-h-12 w-auto max-w-full object-contain" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      );
    case 'reviews':
      return (
        <section aria-labelledby="reviews-heading" className="bg-secondary/50 py-10">
          <div className="mx-auto max-w-7xl px-4">
            <h2 id="reviews-heading" className="mb-6 text-2xl font-bold tracking-tight text-navy dark:text-white">{s.title}</h2>
            <ul className="grid gap-4 md:grid-cols-3">
              {s.reviews.slice(0, 3).map((r) => (
                <li key={r.id}>
                  <Card className="flex h-full flex-col gap-3 p-5">
                    <Quote className="size-6 text-primary/40" aria-hidden />
                    <Stars value={r.rating} showCount={false} />
                    {r.body && <p className="line-clamp-4 text-sm leading-relaxed">{r.body}</p>}
                    <p className="mt-auto text-xs text-muted-foreground">
                      {r.author} on <Link to={`/product/${r.product.slug}`} className="font-medium text-primary hover:underline">{r.product.title}</Link>
                    </p>
                  </Card>
                </li>
              ))}
            </ul>
          </div>
        </section>
      );
  }
}

export default function Home() {
  const { data: s } = useSettings();
  const home = useHome();
  const name = s?.['store.name'] || 'Sweet Computers and Communication';
  useDocumentMeta({ description: s?.['seo.defaults']?.description || undefined, storeName: name });

  return (
    <>
      {home.isPending ? (
        <div className="bg-navy"><div className="mx-auto max-w-7xl px-4 py-20"><Skeleton className="h-64 bg-white/10" /></div></div>
      ) : (
        <HeroCarousel banners={home.data?.hero ?? []} storeName={name} />
      )}
      {home.isPending ? (
        <ProductShelf title="Loading…" loading />
      ) : home.isError ? (
        // Catalog unavailable: still let people browse categories.
        <ShopByCategory title="Shop by Category" />
      ) : (
        home.data.sections.map((sec) => <Section key={sec.key} s={sec} />)
      )}
    </>
  );
}
