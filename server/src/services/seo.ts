import { optimizedImage } from '@shared/catalog';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { escapeHtml } from './email/templates';
import { allCategories, hiddenCategoryIds, resolveCategory } from './catalog/categories';
import { visibleWhere } from './catalog/listing';
import { productBySlug } from './catalog/products';
import { getPublicSettings } from './settings';
import { absoluteUrl } from './media';

/** XML sitemap: home, visible categories and published products. Private pages are excluded. */
export async function sitemapXml(): Promise<string> {
  const [cats, hidden, products, pages] = await Promise.all([
    allCategories(),
    hiddenCategoryIds(),
    prisma.product.findMany({ where: await visibleWhere(), select: { slug: true, updatedAt: true }, take: 45_000 }),
    prisma.cmsPage.findMany({ where: { isPublished: true }, select: { slug: true, updatedAt: true } }),
  ]);
  const url = (loc: string, lastmod?: Date) =>
    `<url><loc>${escapeHtml(env.APP_URL + loc)}</loc>${lastmod ? `<lastmod>${lastmod.toISOString().slice(0, 10)}</lastmod>` : ''}</url>`;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    url('/'),
    url('/shop'),
    url('/contact'),
    url('/faq'),
    url('/sitemap'),
    ...pages.map((p) => url(`/pages/${p.slug}`, p.updatedAt)),
    ...cats.filter((c) => !hidden.has(c.id)).map((c) => url(`/category/${c.slug}`)),
    ...products.map((p) => url(`/product/${p.slug}`, p.updatedAt)),
    '</urlset>',
  ].join('\n');
}

interface PageMeta {
  title: string;
  siteName?: string;
  description: string;
  image?: string | null;
  type?: 'website' | 'product';
  noindex?: boolean;
  /** HTTP status for the SPA shell (404 for unknown products/categories, so crawlers drop them). */
  status?: number;
  jsonLd?: object[];
}

const PRIVATE_PREFIXES = ['/admin', '/account', '/checkout', '/cart', '/login', '/register', '/reset-password', '/verify-email', '/forgot-password', '/order', '/newsletter'];

/**
 * Server-side meta for the SPA's index.html, so crawlers and link previews (WhatsApp, Facebook, X)
 * see real titles, descriptions, Open Graph images and structured data without running JavaScript.
 */
export async function metaForPath(pathname: string): Promise<PageMeta> {
  const s = await getPublicSettings();
  const store = s['store.name'] || 'Sweet Computers and Communication';
  const seo = s['seo.defaults'];
  const fallback: PageMeta = {
    siteName: store,
    title: seo?.title || store,
    description: seo?.description || `Shop laptops, desktops, accessories, networking and communication equipment and software from ${store}.`,
    image: seo?.ogImageUrl || null,
  };
  if (PRIVATE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return { ...fallback, noindex: true };
  if (pathname === '/') {
    // Only details the store has actually entered in settings are published.
    const sameAs = Object.values(s['social.links'] ?? {}).filter((v): v is string => typeof v === 'string' && v.startsWith('https://'));
    const org: Record<string, unknown> = { '@context': 'https://schema.org', '@type': 'Organization', name: store, url: `${env.APP_URL}/` };
    if (s['store.logoUrl']) org.logo = absoluteUrl(s['store.logoUrl']);
    if (sameAs.length) org.sameAs = sameAs;
    if (s['contact.phone'] || s['contact.email']) {
      org.contactPoint = { '@type': 'ContactPoint', contactType: 'customer service', areaServed: 'NG', ...(s['contact.phone'] ? { telephone: s['contact.phone'] } : {}), ...(s['contact.email'] ? { email: s['contact.email'] } : {}) };
    }
    const site = {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: store,
      url: `${env.APP_URL}/`,
      potentialAction: { '@type': 'SearchAction', target: `${env.APP_URL}/search?q={search_term_string}`, 'query-input': 'required name=search_term_string' },
    };
    return { ...fallback, jsonLd: [org, site] };
  }
  if (pathname === '/shop') return { ...fallback, title: `Shop all products | ${store}` };

  const product = pathname.match(/^\/product\/([^/]+)\/?$/);
  if (product) {
    const found = await productBySlug(decodeURIComponent(product[1]!));
    if (!found) return { ...fallback, title: `Product not found | ${store}`, noindex: true, status: 404 };
    const p = found.detail;
    const crumbs = [{ name: 'Home', url: env.APP_URL + '/' }, ...p.breadcrumbs.map((b) => ({ name: b.name, url: `${env.APP_URL}/category/${b.slug}` }))];
    const availability =
      p.stock.status === 'out_of_stock' ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock';
    const productLd: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: p.title,
      sku: p.sku,
      description: p.seo.description,
      image: p.images.map((i) => absoluteUrl(i.url)),
      ...(p.brand ? { brand: { '@type': 'Brand', name: p.brand.name } } : {}),
      itemCondition: `https://schema.org/${p.condition === 'NEW' ? 'NewCondition' : p.condition === 'USED' ? 'UsedCondition' : 'RefurbishedCondition'}`,
      offers: {
        '@type': p.variants.length > 1 ? 'AggregateOffer' : 'Offer',
        priceCurrency: 'NGN',
        ...(p.variants.length > 1
          ? { lowPrice: p.price, highPrice: p.variants.map((v) => Number(v.price)).reduce((a, b) => Math.max(a, b), 0).toFixed(2), offerCount: p.variants.length }
          : { price: p.price }),
        availability,
        url: `${env.APP_URL}/product/${p.slug}`,
      },
    };
    // Ratings only when real approved reviews exist.
    if (p.rating.count > 0) productLd.aggregateRating = { '@type': 'AggregateRating', ratingValue: p.rating.average, reviewCount: p.rating.count };
    return {
      title: `${p.seo.title} | ${store}`,
      description: p.seo.description,
      image: p.images[0] ? optimizedImage(p.images[0].url, 1200) : fallback.image,
      type: 'product',
      jsonLd: [productLd, breadcrumbLd(crumbs.concat({ name: p.title, url: `${env.APP_URL}/product/${p.slug}` }))],
    };
  }

  const category = pathname.match(/^\/category\/([^/]+)\/?$/);
  if (category) {
    const r = await resolveCategory(decodeURIComponent(category[1]!));
    if (!r) return { ...fallback, title: `Category not found | ${store}`, noindex: true, status: 404 };
    return {
      title: `${r.category.seoTitle || r.category.name} | ${store}`,
      description: r.category.seoDescription || r.category.description || `Shop ${r.category.name} at ${store}.`,
      image: r.category.imageUrl || fallback.image,
      jsonLd: [
        breadcrumbLd([
          { name: 'Home', url: env.APP_URL + '/' },
          ...r.breadcrumbs.map((b) => ({ name: b.name, url: `${env.APP_URL}/category/${b.slug}` })),
        ]),
      ],
    };
  }
  const page = pathname.match(/^\/pages\/([^/]+)\/?$/);
  if (page) {
    const p = await prisma.cmsPage.findFirst({ where: { slug: decodeURIComponent(page[1]!), isPublished: true } });
    if (!p) return { ...fallback, title: `Page not found | ${store}`, noindex: true, status: 404 };
    const plain = p.body.replace(/[#*_>]+/g, ' ').replace(/\s+/g, ' ').trim();
    return { title: `${p.seoTitle || p.title} | ${store}`, description: p.seoDescription || plain.slice(0, 160), image: fallback.image };
  }
  if (pathname === '/faq') return { ...fallback, title: `Frequently asked questions | ${store}` };
  if (pathname === '/contact') return { ...fallback, title: `Contact us | ${store}` };
  if (pathname === '/sitemap') return { ...fallback, title: `Sitemap | ${store}`, description: `Every category, brand and information page on ${store}.` };
  if (pathname === '/search') return { ...fallback, title: `Search | ${store}`, noindex: true };
  if (pathname === '/compare') return { ...fallback, title: `Compare products | ${store}`, noindex: true };
  return fallback;
}

function breadcrumbLd(items: { name: string; url: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: it.url })),
  };
}

/** Injects meta into the built index.html (between <head> markers / replacing the default title+description). */
export function renderIndexHtml(template: string, meta: PageMeta, pathname: string): string {
  const canonical = env.APP_URL + (pathname === '/' ? '/' : pathname.replace(/\/$/, ''));
  // JSON-LD must not be able to close the script tag.
  const ld = (meta.jsonLd ?? []).map((o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`).join('');
  const tags = [
    `<link rel="canonical" href="${escapeHtml(canonical)}" />`,
    meta.noindex ? '<meta name="robots" content="noindex, nofollow" />' : '',
    `<meta property="og:type" content="${meta.type ?? 'website'}" />`,
    meta.siteName ? `<meta property="og:site_name" content="${escapeHtml(meta.siteName)}" />` : '',
    `<meta property="og:title" content="${escapeHtml(meta.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(meta.description)}" />`,
    `<meta property="og:url" content="${escapeHtml(canonical)}" />`,
    meta.image ? `<meta property="og:image" content="${escapeHtml(absoluteUrl(meta.image))}" />` : '',
    `<meta name="twitter:card" content="${meta.image ? 'summary_large_image' : 'summary'}" />`,
    ld,
  ].join('');
  return template
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(meta.title)}</title>`)
    .replace(/<meta name="description"[^>]*>/, `<meta name="description" content="${escapeHtml(meta.description)}" />`)
    .replace('</head>', `${tags}</head>`);
}
