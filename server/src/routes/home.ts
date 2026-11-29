import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import { newsletterSchema, type BannerDTO, type HomeResponse, type HomeSectionDTO } from '@shared/catalog';
import { prisma } from '../lib/prisma';
import { parse } from '../middleware/validate';
import { rateLimit } from '../middleware/rateLimit';
import { resolveCategory } from '../services/catalog/categories';
import { cardsByIds, cardsWhere } from '../services/catalog/products';
import { inStockWhere } from '../services/catalog/listing';
import { audit } from '../services/audit';
import { getBrand, sendEmail } from '../services/email/mailer';
import { basicEmail } from '../services/email/templates';
import { newsletterUnsubscribeUrl } from '../services/engage';

export const homeRouter = Router();

interface SectionConfig {
  productIds?: string[];
  categorySlugs?: string[];
  limit?: number;
  items?: { title: string; text: string; icon?: string }[];
}

function readConfig(json: Prisma.JsonValue | null): SectionConfig {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return {};
  const c = json as Record<string, unknown>;
  const strArr = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined);
  return {
    productIds: strArr(c.productIds),
    categorySlugs: strArr(c.categorySlugs),
    limit: typeof c.limit === 'number' ? Math.min(Math.max(c.limit, 1), 24) : undefined,
    items: Array.isArray(c.items)
      ? c.items.flatMap((i) => {
          if (!i || typeof i !== 'object') return [];
          const { title, text, icon } = i as Record<string, unknown>;
          return typeof title === 'string' && typeof text === 'string' ? [{ title, text, icon: typeof icon === 'string' ? icon : undefined }] : [];
        })
      : undefined,
  };
}

/** Default category scopes for themed sections (admins can override with config.categorySlugs). */
const DEFAULT_SCOPES: Record<string, string[]> = {
  laptops: ['computers-laptops'],
  accessories: ['accessories'],
  networking: ['networking', 'communications'],
};

async function categoryScope(slugs: string[]) {
  const ids = (await Promise.all(slugs.map(resolveCategory))).flatMap((r) => r?.descendantIds ?? []);
  return ids;
}

function bannerDTO(b: {
  id: string; title: string; subtitle: string | null; imageUrl: string | null; mobileImageUrl: string | null;
  ctaLabel: string | null; ctaUrl: string | null; secondaryCtaLabel: string | null; secondaryCtaUrl: string | null;
}): BannerDTO {
  return { ...b };
}

homeRouter.get('/home', async (_req, res) => {
  const now = new Date();
  const activeBanner = {
    isActive: true,
    AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: now } }] }],
  };
  const bannerSelect = {
    id: true, title: true, subtitle: true, imageUrl: true, mobileImageUrl: true,
    ctaLabel: true, ctaUrl: true, secondaryCtaLabel: true, secondaryCtaUrl: true,
  } as const;
  const [heroRows, promoRows, sectionRows] = await Promise.all([
    prisma.banner.findMany({ where: { placement: 'HERO', ...activeBanner }, orderBy: { sortOrder: 'asc' }, take: 6, select: bannerSelect }),
    prisma.banner.findMany({ where: { placement: 'HOME_PROMO', ...activeBanner }, orderBy: { sortOrder: 'asc' }, take: 4, select: bannerSelect }),
    prisma.homeSection.findMany({ where: { isVisible: true }, orderBy: { sortOrder: 'asc' } }),
  ]);

  const sections: HomeSectionDTO[] = [];
  for (const s of sectionRows) {
    const cfg = readConfig(s.config);
    const limit = cfg.limit ?? 8;
    const base = { key: s.key, title: s.title };
    const handPicked = cfg.productIds?.length ? await cardsByIds(cfg.productIds.slice(0, limit)) : null;

    switch (s.key) {
      case 'hero':
        break; // rendered from banners
      case 'shop_by_category':
        sections.push({ ...base, kind: 'categories' });
        break;
      case 'recently_viewed':
      case 'recommended':
      case 'newsletter':
        sections.push({ ...base, kind: s.key });
        break;
      case 'why_us':
        // Only shown when an admin has written the content — no invented claims.
        if (cfg.items?.length) sections.push({ ...base, kind: 'why_us', items: cfg.items.slice(0, 6) });
        break;
      case 'brands': {
        // Logo strip: visible brands that have a logo (brands without one stay in the shop filters only).
        const brands = await prisma.brand.findMany({
          where: { isVisible: true, logoUrl: { not: null } },
          orderBy: { name: 'asc' },
          take: cfg.limit ?? 24,
          select: { name: true, slug: true, logoUrl: true },
        });
        if (brands.length) sections.push({ ...base, kind: 'brands', brands: brands.map((b) => ({ name: b.name, slug: b.slug, logoUrl: b.logoUrl! })) });
        break;
      }
      case 'reviews': {
        const reviews = await prisma.review.findMany({
          where: { status: 'APPROVED', rating: { gte: 4 }, body: { not: null }, product: { isPublished: true } },
          orderBy: { createdAt: 'desc' },
          take: 6,
          select: {
            id: true, rating: true, title: true, body: true, isVerifiedPurchase: true, createdAt: true,
            user: { select: { firstName: true, lastName: true } },
            product: { select: { title: true, slug: true } },
          },
        });
        if (reviews.length) {
          sections.push({
            ...base,
            kind: 'reviews',
            reviews: reviews.map((r) => ({
              id: r.id, rating: r.rating, title: r.title, body: r.body, isVerifiedPurchase: r.isVerifiedPurchase,
              createdAt: r.createdAt.toISOString(), author: `${r.user.firstName} ${r.user.lastName.charAt(0)}.`, product: r.product,
            })),
          });
        }
        break;
      }
      default: {
        let products = handPicked;
        let viewAllHref: string | null = null;
        if (!products) {
          switch (s.key) {
            case 'featured':
              products = await cardsWhere({ isFeatured: true }, [{ updatedAt: 'desc' }], limit);
              break;
            case 'latest':
              products = await cardsWhere({}, [{ createdAt: 'desc' }], limit);
              viewAllHref = '/shop?sort=newest';
              break;
            case 'best_sellers':
              products = await cardsWhere({ salesCount: { gt: 0 } }, [{ salesCount: 'desc' }], limit);
              viewAllHref = '/shop?sort=popular';
              break;
            case 'special_offers':
              products = await cardsWhere({ AND: [{ discountPercent: { gt: 0 } }, inStockWhere()] }, [{ discountPercent: 'desc' }], limit);
              viewAllHref = '/shop?sort=discount';
              break;
            default: {
              const slugs = cfg.categorySlugs ?? DEFAULT_SCOPES[s.key];
              if (!slugs) break;
              const ids = await categoryScope(slugs);
              if (ids.length) {
                products = await cardsWhere({ categories: { some: { categoryId: { in: ids } } } }, [{ salesCount: 'desc' }, { createdAt: 'desc' }], limit);
                viewAllHref = `/category/${slugs[0]}`;
              }
            }
          }
        }
        // Empty product rows are hidden rather than shown as blank shelves.
        if (products?.length) sections.push({ ...base, kind: 'products', products, viewAllHref });
      }
    }
  }

  const body: HomeResponse = { hero: heroRows.map(bannerDTO), promos: promoRows.map(bannerDTO), sections };
  res.set('Cache-Control', 'public, max-age=60');
  res.json(body);
});

homeRouter.post(
  '/newsletter',
  rateLimit({ name: 'newsletter-ip', max: 10, windowSeconds: 3600 }),
  async (req, res) => {
    const { email, source } = parse(newsletterSchema, req.body);
    const existing = await prisma.newsletterSubscriber.findUnique({ where: { email } });
    if (!existing) {
      await prisma.newsletterSubscriber.create({ data: { email, source: source ?? 'storefront' } });
      await audit(req, 'newsletter.subscribe', { entityType: 'newsletter', metadata: { source: source ?? 'storefront' } });
      const brand = await getBrand();
      await sendEmail(email, 'newsletter_welcome', basicEmail(brand, {
        subject: `You’re subscribed to ${brand.storeName}`,
        heading: 'Thanks for subscribing',
        paragraphs: ['You’ll hear from us about new arrivals, restocks and offers.', 'Didn’t sign up, or changed your mind? Use the link below to unsubscribe at any time.'],
        cta: { label: 'Unsubscribe', url: newsletterUnsubscribeUrl(email) },
      }));
    } else if (existing.unsubscribedAt) {
      await prisma.newsletterSubscriber.update({ where: { email }, data: { unsubscribedAt: null, source: source ?? existing.source } });
    }
    // Same response either way, so the endpoint can't be used to test whether an email is subscribed.
    res.json({ ok: true, message: "Thanks! You're on the list for new arrivals and offers." });
  },
);
