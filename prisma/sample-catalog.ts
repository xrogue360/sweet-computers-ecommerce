/**
 * ⚠️  DEVELOPMENT-ONLY SAMPLE CATALOG (used by seed-dev.ts, never by seed-base).
 * Brands are fictional and suffixed "(Sample)", every title starts with "[SAMPLE]", SKUs start
 * with "DEV-", and prices are made up for UI testing — none of this is real store data.
 * Products have no photos; the storefront shows its built-in placeholder artwork.
 */
import { Prisma, type PrismaClient } from '@prisma/client';
import { refreshProductDenormalized } from '../server/src/services/catalog/denormalize';

type Cond = 'NEW' | 'OPEN_BOX' | 'REFURBISHED' | 'USED';
interface SampleVariant { sku: string; name: string; options: Record<string, string>; price: number; sale?: number; stock: number }
interface Sample {
  sku: string;
  title: string;
  brand: string;
  categories: string[];
  price: number;
  sale?: number;
  stock?: number;
  condition?: Cond;
  type?: 'DIGITAL';
  featured?: boolean;
  sales?: number;
  warranty?: string;
  attrs?: Record<string, string>;
  specs?: [string, string, string][];
  variants?: SampleVariant[];
  short: string;
  ageDays: number;
  ratings?: number[];
}

const BRANDS = ['Novatek', 'Voltaris', 'Cirrus', 'Linkra', 'Printwell'];

const laptopSpecs = (cpu: string, ram: string, storage: string, screen: string): [string, string, string][] => [
  ['Performance', 'Processor', cpu],
  ['Performance', 'Memory', ram],
  ['Storage', 'Drive', storage],
  ['Display', 'Screen size', screen],
  ['Connectivity', 'Wireless', 'Wi-Fi 6, Bluetooth 5.2'],
];

const SAMPLES: Sample[] = [
  {
    sku: 'DEV-LAP-AERO14', title: 'Novatek Aero 14 Laptop', brand: 'Novatek', categories: ['computers-laptops'], price: 650000,
    featured: true, sales: 42, warranty: '1 year (sample)', short: 'Light 14-inch laptop for work and study.', ageDays: 12,
    attrs: { cpu: 'Intel Core i5', screen_size: '14"', os: 'Windows 11' }, specs: laptopSpecs('Intel Core i5 (sample)', '8–16 GB', 'SSD', '14" FHD'),
    variants: [
      { sku: 'DEV-LAP-AERO14-8-256', name: '8GB / 256GB SSD', options: { ram: '8GB', storage: '256GB SSD' }, price: 650000, stock: 7 },
      { sku: 'DEV-LAP-AERO14-16-512', name: '16GB / 512GB SSD', options: { ram: '16GB', storage: '512GB SSD' }, price: 780000, sale: 740000, stock: 3 },
      { sku: 'DEV-LAP-AERO14-16-1TB', name: '16GB / 1TB SSD', options: { ram: '16GB', storage: '1TB SSD' }, price: 860000, stock: 0 },
    ],
    ratings: [5, 4, 5],
  },
  {
    sku: 'DEV-LAP-PRO16', title: 'Novatek Pro 16 Laptop Core i7 16GB 1TB', brand: 'Novatek', categories: ['computers-laptops', 'computers-workstations'],
    price: 1250000, stock: 2, sales: 9, short: 'Powerful 16-inch laptop for creators.', ageDays: 30, warranty: '1 year (sample)',
    attrs: { cpu: 'Intel Core i7', ram: '16GB', storage: '1TB SSD', screen_size: '16"', gpu: 'Dedicated', os: 'Windows 11' },
    specs: laptopSpecs('Intel Core i7 (sample)', '16 GB', '1 TB SSD', '16" QHD'), ratings: [5, 5],
  },
  {
    sku: 'DEV-LAP-SLIM15', title: 'Voltaris Slim 15 Laptop Ryzen 5 8GB 512GB', brand: 'Voltaris', categories: ['computers-laptops'],
    price: 590000, sale: 549000, stock: 11, sales: 31, featured: true, short: 'Everyday 15.6-inch laptop.', ageDays: 3,
    attrs: { cpu: 'AMD Ryzen 5', ram: '8GB', storage: '512GB SSD', screen_size: '15.6"', os: 'Windows 11' },
    specs: laptopSpecs('AMD Ryzen 5 (sample)', '8 GB', '512 GB SSD', '15.6" FHD'), ratings: [4, 4, 3, 5],
  },
  {
    sku: 'DEV-LAP-BOOK13R', title: 'Voltaris Book 13 Refurbished Laptop Core i5 8GB 256GB', brand: 'Voltaris', categories: ['computers-laptops'],
    price: 380000, stock: 4, condition: 'REFURBISHED', sales: 14, short: 'Graded refurbished 13-inch laptop.', ageDays: 45,
    attrs: { cpu: 'Intel Core i5', ram: '8GB', storage: '256GB SSD', screen_size: '13.3"' }, ratings: [4],
  },
  {
    sku: 'DEV-LAP-EDU11', title: 'Novatek Edu 11 Student Laptop 4GB 64GB', brand: 'Novatek', categories: ['computers-laptops'],
    price: 210000, stock: 0, sales: 20, short: 'Compact laptop for students.', ageDays: 60, attrs: { ram: '4GB', storage: '64GB eMMC', screen_size: '11.6"' },
  },
  {
    sku: 'DEV-DSK-TOWER', title: 'Voltaris Tower Desktop Core i5 16GB 512GB', brand: 'Voltaris', categories: ['computers-desktops'],
    price: 520000, stock: 5, sales: 6, short: 'Upgradeable office desktop.', ageDays: 20, attrs: { cpu: 'Intel Core i5', ram: '16GB', storage: '512GB SSD' },
  },
  {
    sku: 'DEV-DSK-MINI', title: 'Novatek Mini PC 8GB 256GB', brand: 'Novatek', categories: ['computers-mini-pcs'],
    price: 310000, stock: 8, sales: 4, short: 'Palm-sized PC for desks and kiosks.', ageDays: 8, attrs: { ram: '8GB', storage: '256GB SSD' },
  },
  {
    sku: 'DEV-ACC-MON24', title: 'Cirrus 24" IPS Monitor', brand: 'Cirrus', categories: ['accessories-monitors'],
    price: 145000, sale: 129000, stock: 9, sales: 18, short: '24-inch Full HD IPS display.', ageDays: 15, attrs: { screen_size: '24"' }, ratings: [5, 4],
  },
  {
    sku: 'DEV-ACC-KBCOMBO', title: 'Cirrus Wireless Keyboard and Mouse Combo', brand: 'Cirrus', categories: ['accessories-keyboards', 'accessories-mice'],
    price: 28000, stock: 40, sales: 75, short: 'Quiet wireless desktop set.', ageDays: 90,
  },
  {
    sku: 'DEV-ACC-MOUSE', title: 'Cirrus Ergonomic Mouse', brand: 'Cirrus', categories: ['accessories-mice'], price: 15000, sales: 50,
    short: 'Comfortable wireless mouse.', ageDays: 25,
    variants: [
      { sku: 'DEV-ACC-MOUSE-BLK', name: 'Black', options: { color: 'Black' }, price: 15000, stock: 20 },
      { sku: 'DEV-ACC-MOUSE-WHT', name: 'White', options: { color: 'White' }, price: 15000, sale: 13500, stock: 2 },
    ],
  },
  { sku: 'DEV-ACC-BAG', title: 'Laptop Backpack 15.6"', brand: 'Cirrus', categories: ['accessories-bags'], price: 22000, stock: 25, sales: 33, short: 'Padded, water-resistant backpack.', ageDays: 50 },
  { sku: 'DEV-ACC-HEADSET', title: 'Cirrus USB Headset with Mic', brand: 'Cirrus', categories: ['accessories-headsets'], price: 19000, stock: 14, sales: 22, short: 'Clear calls and online classes.', ageDays: 35 },
  { sku: 'DEV-CMP-RAM16', title: '16GB DDR4 3200 Laptop RAM', brand: 'Voltaris', categories: ['components-ram'], price: 38000, stock: 30, sales: 40, short: 'SO-DIMM memory upgrade.', ageDays: 70, attrs: { ram: '16GB' } },
  { sku: 'DEV-CMP-SSD1T', title: '1TB NVMe SSD', brand: 'Voltaris', categories: ['components-ssd'], price: 72000, sale: 65000, stock: 12, sales: 28, short: 'Fast PCIe NVMe storage.', ageDays: 10, attrs: { storage: '1TB SSD' }, ratings: [5] },
  { sku: 'DEV-OTH-HDD2T', title: 'Portable 2TB External Hard Drive', brand: 'Voltaris', categories: ['other-electronics-storage-devices'], price: 85000, stock: 6, sales: 12, short: 'USB 3.0 portable storage.', ageDays: 40, attrs: { storage: '2TB HDD' } },
  {
    sku: 'DEV-NET-AX1800', title: 'Linkra AX1800 Wi-Fi 6 Router', brand: 'Linkra', categories: ['networking-routers'], price: 78000, stock: 15, sales: 37,
    featured: true, short: 'Dual-band Wi-Fi 6 for homes and offices.', ageDays: 5, ratings: [5, 4, 4],
    specs: [['Wireless', 'Standard', 'Wi-Fi 6 (802.11ax)'], ['Wireless', 'Speed', 'Up to 1800 Mbps'], ['Ports', 'LAN', '4 × Gigabit']],
  },
  { sku: 'DEV-NET-SW8', title: 'Linkra 8-Port Gigabit Switch', brand: 'Linkra', categories: ['networking-switches'], price: 32000, stock: 20, sales: 19, short: 'Unmanaged desktop switch.', ageDays: 55 },
  { sku: 'DEV-NET-CAT6', title: 'Linkra Cat6 Ethernet Cable 305m Box', brand: 'Linkra', categories: ['networking-cables'], price: 95000, stock: 3, sales: 8, short: 'Solid copper Cat6 for installations.', ageDays: 80 },
  { sku: 'DEV-NET-WIFIUSB', title: 'Linkra USB Wi-Fi Adapter AC600', brand: 'Linkra', categories: ['networking-wi-fi-adapters'], price: 9500, stock: 50, sales: 60, short: 'Add Wi-Fi to any desktop.', ageDays: 100 },
  { sku: 'DEV-OFF-LASER', title: 'Printwell Mono Laser Printer', brand: 'Printwell', categories: ['office-printers'], price: 185000, stock: 4, sales: 7, short: 'Fast, economical office printing.', ageDays: 28 },
  { sku: 'DEV-OFF-TONER', title: 'Printwell Toner Cartridge', brand: 'Printwell', categories: ['office-toner'], price: 35000, stock: 18, sales: 26, short: 'Replacement toner for Printwell lasers.', ageDays: 28 },
  { sku: 'DEV-OFF-UPS1200', title: 'Printwell 1200VA UPS', brand: 'Printwell', categories: ['office-ups'], price: 98000, sale: 89000, stock: 7, sales: 15, short: 'Battery backup for PCs and routers.', ageDays: 18 },
  { sku: 'DEV-COM-TAB10', title: 'Voltaris Tab 10 Tablet 4GB 64GB', brand: 'Voltaris', categories: ['communications-tablets'], price: 165000, stock: 9, sales: 11, short: '10-inch tablet for media and calls.', ageDays: 6, attrs: { ram: '4GB', storage: '64GB', screen_size: '10.1"', os: 'Android' } },
  {
    sku: 'DEV-COM-PHONEX', title: 'Voltaris Phone X 8GB 128GB', brand: 'Voltaris', categories: ['communications-phones'], price: 240000, sales: 17,
    short: 'Dual-SIM smartphone.', ageDays: 2, attrs: { ram: '8GB', storage: '128GB', os: 'Android' },
    variants: [
      { sku: 'DEV-COM-PHONEX-BLU', name: 'Ocean Blue', options: { color: 'Ocean Blue' }, price: 240000, stock: 5 },
      { sku: 'DEV-COM-PHONEX-GRY', name: 'Graphite', options: { color: 'Graphite' }, price: 240000, stock: 0 },
    ],
  },
  {
    sku: 'DEV-SW-OFFICE', title: 'Office Productivity Suite Licence (Digital)', brand: 'Novatek', categories: ['software-productivity'], price: 45000,
    type: 'DIGITAL', sales: 23, short: 'Digital licence delivered after verified payment.', ageDays: 14,
  },
  { sku: 'DEV-OTH-PB20K', title: '20000mAh Power Bank', brand: 'Voltaris', categories: ['other-electronics-power-banks'], price: 18000, stock: 35, sales: 55, short: 'Fast-charging power bank.', ageDays: 22 },
];

const slug = (s: string) => s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export async function seedSampleCatalog(prisma: PrismaClient) {
  const reviewers = await prisma.user.findMany({ where: { email: { endsWith: '@dev.sweet.test' } }, orderBy: { email: 'asc' }, select: { id: true } });
  const attrs = new Map((await prisma.attribute.findMany()).map((a) => [a.key, a.id]));
  const brandIds = new Map<string, string>();
  for (const b of BRANDS) {
    const name = `${b} (Sample)`;
    const row = await prisma.brand.upsert({ where: { slug: `${slug(b)}-sample` }, update: {}, create: { name, slug: `${slug(b)}-sample` } });
    brandIds.set(b, row.id);
  }

  let created = 0;
  for (const s of SAMPLES) {
    if (await prisma.product.findUnique({ where: { sku: s.sku } })) continue;
    const cats = await prisma.category.findMany({ where: { slug: { in: s.categories } }, select: { id: true, slug: true } });
    const title = `[SAMPLE] ${s.title}`;
    const createdAt = new Date(Date.now() - s.ageDays * 86_400_000);
    const product = await prisma.product.create({
      data: {
        sku: s.sku,
        title,
        slug: slug(`sample ${s.title}`),
        brandId: brandIds.get(s.brand),
        type: s.type ?? 'PHYSICAL',
        condition: s.condition ?? 'NEW',
        shortDescription: `${s.short} Development sample — not a real listing.`,
        description: `${s.short}\n\nThis is DEVELOPMENT SAMPLE DATA used to test the storefront. Specifications and prices are illustrative only.`,
        specifications: s.specs ? s.specs.map(([group, label, value]) => ({ group, label, value })) : Prisma.JsonNull,
        regularPrice: s.price,
        salePrice: s.sale ?? null,
        warranty: s.warranty ?? null,
        isFeatured: Boolean(s.featured),
        isPublished: true,
        hasVariants: Boolean(s.variants?.length),
        salesCount: s.sales ?? 0,
        tags: ['sample'],
        createdAt,
        licenseInfo: s.type === 'DIGITAL' ? 'Sample licence terms — development only.' : null,
        categories: { create: cats.map((c, i) => ({ categoryId: c.id, isPrimary: i === 0 && c.slug === s.categories[0] })) },
        attributes: {
          create: Object.entries(s.attrs ?? {}).flatMap(([k, v]) => (attrs.has(k) ? [{ attributeId: attrs.get(k)!, value: v }] : [])),
        },
        inventory: s.variants?.length || s.type === 'DIGITAL' ? undefined : { create: { onHand: s.stock ?? 0, lowStockThreshold: 3 } },
      },
    });
    if (s.type === 'DIGITAL') {
      await prisma.inventory.create({ data: { productId: product.id, onHand: 0, trackInventory: false } });
    }
    for (const [i, v] of (s.variants ?? []).entries()) {
      await prisma.productVariant.create({
        data: {
          productId: product.id, sku: v.sku, name: v.name, options: v.options, regularPrice: v.price, salePrice: v.sale ?? null, sortOrder: i,
          inventory: { create: { onHand: v.stock, lowStockThreshold: 3 } },
        },
      });
    }
    for (const [i, rating] of (s.ratings ?? []).entries()) {
      const user = reviewers[i % reviewers.length];
      if (!user) break;
      await prisma.review.create({
        data: {
          productId: product.id, userId: user.id, rating, status: 'APPROVED',
          title: rating >= 4 ? '[SAMPLE] Works well' : '[SAMPLE] Okay overall',
          body: '[SAMPLE] Development review text used to test ratings and review display.',
        },
      });
    }
    await refreshProductDenormalized(prisma, product.id);
    created++;
  }

  const banners = [
    { title: '[SAMPLE] Back-to-work laptop deals', subtitle: 'Development sample banner — replace from the admin dashboard.', ctaLabel: 'Shop laptops', ctaUrl: '/category/computers-laptops', secondaryCtaLabel: 'Explore categories', secondaryCtaUrl: '/#categories' },
    { title: '[SAMPLE] Faster Wi-Fi for home and office', subtitle: 'Development sample banner for networking gear.', ctaLabel: 'Shop networking', ctaUrl: '/category/networking', secondaryCtaLabel: null, secondaryCtaUrl: null },
  ];
  for (const [i, b] of banners.entries()) {
    const exists = await prisma.banner.findFirst({ where: { title: b.title } });
    if (!exists) await prisma.banner.create({ data: { ...b, placement: 'HERO', sortOrder: i } });
  }
  console.log(`✓ sample catalog: ${created} [SAMPLE] products created (${SAMPLES.length - created} already present), ${banners.length} sample banners`);
}

/** Backfills denormalised columns for all sample products (safe to re-run). */
export async function refreshSampleDenormalized(prisma: PrismaClient) {
  const rows = await prisma.product.findMany({ where: { sku: { startsWith: 'DEV-' } }, select: { id: true } });
  for (const r of rows) await refreshProductDenormalized(prisma, r.id);
}

/**
 * DEVELOPMENT-ONLY sample delivery zones, pickup point and coupons (all names/codes contain
 * "SAMPLE"). Fees are illustrative — real rates are configured by an admin (Phase 4/5).
 */
export async function seedSampleCommerce(prisma: PrismaClient) {
  const zones = [
    { name: '[SAMPLE] Lagos', states: ['Lagos'], baseFee: 2500, threshold: 500000, min: 1, max: 2, rates: [{ state: 'Lagos', city: 'Ikeja', fee: 2000 }] },
    { name: '[SAMPLE] South West', states: ['Ogun', 'Oyo', 'Osun', 'Ondo', 'Ekiti'], baseFee: 4500, threshold: null, min: 2, max: 4, rates: [] },
    { name: '[SAMPLE] FCT & North Central', states: ['FCT', 'Niger', 'Kogi', 'Kwara', 'Nasarawa', 'Plateau', 'Benue'], baseFee: 5500, threshold: null, min: 2, max: 5, rates: [] },
  ];
  for (const [i, z] of zones.entries()) {
    if (await prisma.deliveryZone.findFirst({ where: { name: z.name } })) continue;
    await prisma.deliveryZone.create({
      data: {
        name: z.name, states: z.states, baseFee: z.baseFee, freeShippingThreshold: z.threshold, estimatedDaysMin: z.min, estimatedDaysMax: z.max, sortOrder: i,
        rates: { create: z.rates.map((r) => ({ ...r, estimatedDaysMin: 1, estimatedDaysMax: 1 })) },
      },
    });
  }
  if (!(await prisma.pickupLocation.findFirst({ where: { name: '[SAMPLE] Pickup point' } }))) {
    await prisma.pickupLocation.create({
      data: { name: '[SAMPLE] Pickup point', address: 'Sample address — replace in admin', city: 'Ikeja', state: 'Lagos', openingHours: 'Sample hours' },
    });
  }
  const day = 86_400_000;
  const coupons = [
    { code: 'SAMPLE10', description: '[SAMPLE] 10% off (max ₦50,000) on ₦20,000+', discountType: 'PERCENTAGE' as const, value: 10, maxDiscount: 50000, minSpend: 20000 },
    { code: 'SAMPLEFREESHIP', description: '[SAMPLE] Free delivery on ₦100,000+', discountType: 'FREE_SHIPPING' as const, value: 0, minSpend: 100000 },
    { code: 'SAMPLE5K', description: '[SAMPLE] ₦5,000 off', discountType: 'FIXED' as const, value: 5000, perCustomerLimit: 1 },
    { code: 'SAMPLEEXPIRED', description: '[SAMPLE] Expired coupon for testing', discountType: 'FIXED' as const, value: 1000, expiresAt: new Date(Date.now() - day) },
  ];
  for (const c of coupons) {
    await prisma.coupon.upsert({ where: { code: c.code }, update: {}, create: c });
  }
  console.log(`✓ sample commerce: ${zones.length} [SAMPLE] delivery zones, 1 pickup point, ${coupons.length} SAMPLE coupons`);
}
