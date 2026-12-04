import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Breadcrumbs } from '@/components/shared/Breadcrumbs';
import { Skeleton } from '@/components/ui/misc';
import { useCategories } from '@/hooks/useStore';
import { useDocumentMeta } from '@/hooks/useDocumentMeta';
import { api } from '@/lib/api';

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`sm-${title}`} className="break-inside-avoid">
      <h2 id={`sm-${title}`} className="mb-3 text-lg font-bold text-navy dark:text-white">{title}</h2>
      <ul className="space-y-1.5 text-sm">{children}</ul>
    </section>
  );
}

const Item = ({ to, children }: { to: string; children: ReactNode }) => (
  <li>
    <Link to={to} className="text-foreground/80 hover:text-primary hover:underline">{children}</Link>
  </li>
);

/** Human-readable sitemap: every category, subcategory, brand and info page on one page (linked from the footer). */
export default function Sitemap() {
  useDocumentMeta({ title: 'Sitemap', description: 'Every category, brand and information page on Sweet Computers and Communication.' });
  const { data: categories, isPending } = useCategories();
  const { data: pages } = useQuery({
    queryKey: ['public', 'pages'],
    queryFn: () => api<{ pages: { slug: string; title: string }[] }>('/pages').then((r) => r.pages),
    staleTime: 5 * 60_000,
  });
  const { data: brands } = useQuery({
    queryKey: ['public', 'brands'],
    queryFn: () => api<{ brands: { name: string; slug: string }[] }>('/brands').then((r) => r.brands),
    staleTime: 5 * 60_000,
  });

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <Breadcrumbs items={[{ name: 'Home', href: '/' }, { name: 'Sitemap' }]} />
      <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-navy dark:text-white">Sitemap</h1>
      <p className="mt-1 text-muted-foreground">Everything on the site, in one place.</p>

      <div className="mt-8 grid gap-10 md:grid-cols-[1fr_2fr]">
        <div className="space-y-10">
          <Group title="Shop">
            <Item to="/">Home</Item>
            <Item to="/shop">All products</Item>
            <Item to="/shop?sort=newest">New arrivals</Item>
            <Item to="/shop?sort=discount">Special offers</Item>
            <Item to="/compare">Compare products</Item>
            <Item to="/cart">Cart</Item>
          </Group>
          <Group title="Help & information">
            <Item to="/contact">Contact us</Item>
            <Item to="/faq">Frequently asked questions</Item>
            {pages?.map((p) => <Item key={p.slug} to={`/pages/${p.slug}`}>{p.title}</Item>)}
          </Group>
          <Group title="Your account">
            <Item to="/login">Sign in</Item>
            <Item to="/register">Create an account</Item>
            <Item to="/account">My account</Item>
            <Item to="/account/orders">My orders</Item>
            <Item to="/account/wishlist">Wishlist</Item>
          </Group>
          {brands && brands.length > 0 && (
            <Group title="Brands">
              {brands.map((b) => <Item key={b.slug} to={`/shop?brand=${encodeURIComponent(b.slug)}`}>{b.name}</Item>)}
            </Group>
          )}
        </div>

        <section aria-labelledby="sm-categories">
          <h2 id="sm-categories" className="mb-3 text-lg font-bold text-navy dark:text-white">Categories</h2>
          {isPending ? (
            <div className="space-y-3">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-5 w-2/3" />)}</div>
          ) : (
            <div className="gap-8 sm:columns-2">
              {categories?.map((c) => (
                <div key={c.id} className="mb-6 break-inside-avoid">
                  <Link to={`/category/${c.slug}`} className="font-semibold text-foreground hover:text-primary hover:underline">{c.name}</Link>
                  {c.children.length > 0 && (
                    <ul className="mt-1.5 space-y-1 border-l pl-3 text-sm">
                      {c.children.map((sub) => <Item key={sub.id} to={`/category/${sub.slug}`}>{sub.name}</Item>)}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
