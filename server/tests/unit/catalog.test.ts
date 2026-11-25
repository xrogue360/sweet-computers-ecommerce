import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { optimizedImage, parseListQuery } from '@shared/catalog';
import { buildSearchText, normalizeText } from '../../src/services/catalog/search-text';
import { closestTerm, editDistance, scoreProduct, tokenize } from '../../src/services/catalog/search';
import { discountPercent, effectivePrice } from '../../src/services/catalog/denormalize';
import { stockOf } from '../../src/services/catalog/serialize';
import { renderIndexHtml } from '../../src/services/seo';

const D = (n: number) => new Prisma.Decimal(n);

describe('search text', () => {
  it('normalises hyphenated and dotted words', () => {
    expect(normalizeText('Wi-Fi 6 Router')).toBe('wifi 6 router');
    expect(normalizeText('DEV-NET-AX1800')).toBe('devnetax1800');
    expect(normalizeText('15.6" Laptop')).toBe('156 laptop');
    expect(normalizeText('Café  &  Co')).toBe('cafe co');
  });
  it('tokenizes, de-duplicates and drops stop words', () => {
    expect(tokenize('The Wi-Fi router and the ROUTER')).toEqual(['wifi', 'router']);
  });
  it('builds a padded searchable blob', () => {
    expect(buildSearchText(['Wi-Fi Router', null, 'Linkra'])).toBe(' wifi router linkra ');
  });
});

describe('typo tolerance', () => {
  it('computes edit distance with transpositions', () => {
    expect(editDistance('ruoter', 'router')).toBe(1);
    expect(editDistance('laptp', 'laptop')).toBe(1);
    expect(editDistance('abc', 'xyz12345', 2)).toBe(3);
  });
  it('corrects to the closest frequent term but never "corrects" model numbers', () => {
    const terms = new Map([['laptop', 10], ['lapdog', 1], ['router', 5]]);
    expect(closestTerm('laptp', terms)).toBe('laptop');
    expect(closestTerm('laptop', terms)).toBeNull();
    expect(closestTerm('ax1800', terms)).toBeNull();
    expect(closestTerm('zz', terms)).toBeNull();
  });
  it('ranks exact SKU and title-prefix matches first', () => {
    const a = { title: 'Router X', sku: 'R-1', brand: null, salesCount: 0 };
    const b = { title: 'Cable for Router', sku: 'C-1', brand: null, salesCount: 500 };
    expect(scoreProduct(a, ['router'], 'router')).toBeGreaterThan(scoreProduct(b, ['router'], 'router'));
    expect(scoreProduct(b, ['c1'], 'C-1')).toBeGreaterThan(scoreProduct(a, ['c1'], 'C-1'));
  });
});

describe('pricing', () => {
  it('only honours a sale price below the regular price', () => {
    expect(effectivePrice(D(100), D(80))).toEqual({ price: D(80), onSale: true });
    expect(effectivePrice(D(100), D(100)).onSale).toBe(false);
    expect(effectivePrice(D(100), D(120)).price.toNumber()).toBe(100);
    expect(effectivePrice(D(100), D(0)).onSale).toBe(false);
    expect(effectivePrice(D(100), null).onSale).toBe(false);
  });
  it('floors discount percentages and never goes negative', () => {
    expect(discountPercent(D(780000), D(740000))).toBe(5);
    expect(discountPercent(D(100), D(100))).toBe(0);
    expect(discountPercent(D(0), D(0))).toBe(0);
  });
});

describe('stock status', () => {
  const inv = (onHand: number, reserved = 0, lowStockThreshold = 3, trackInventory = true) => ({ onHand, reserved, lowStockThreshold, trackInventory });
  it('derives status from available = onHand - reserved and hides exact counts unless low', () => {
    expect(stockOf(inv(10), 'PHYSICAL')).toEqual({ status: 'in_stock', available: null });
    expect(stockOf(inv(5, 3), 'PHYSICAL')).toEqual({ status: 'low_stock', available: 2 });
    expect(stockOf(inv(2, 2), 'PHYSICAL')).toEqual({ status: 'out_of_stock', available: 0 });
    expect(stockOf(null, 'PHYSICAL').status).toBe('out_of_stock');
    expect(stockOf(null, 'DIGITAL').status).toBe('in_stock');
    expect(stockOf(inv(0, 0, 3, false), 'PHYSICAL').status).toBe('in_stock');
  });
});

describe('list query parsing', () => {
  it('parses filters, csv lists and attribute params', () => {
    const q = parseListQuery({ brand: 'a,b,a', minPrice: '1000', inStock: '1', 'attr.ram': '8GB,16GB', 'attr.BAD KEY': 'x', sort: 'price_asc' });
    expect(q.brand).toEqual(['a', 'b']);
    expect(q.minPrice).toBe(1000);
    expect(q.inStock).toBe(true);
    expect(q.attributes).toEqual({ ram: ['8GB', '16GB'] });
    expect(q.page).toBe(1);
    expect(q.pageSize).toBe(24);
  });
  it('rejects invalid sort, page size and condition', () => {
    expect(() => parseListQuery({ sort: 'cheapest' })).toThrow();
    expect(() => parseListQuery({ pageSize: '1000' })).toThrow();
    expect(() => parseListQuery({ condition: 'BROKEN' })).toThrow();
  });
});

describe('images and html meta', () => {
  it('adds Cloudinary transformations only to Cloudinary URLs', () => {
    expect(optimizedImage('https://res.cloudinary.com/demo/image/upload/v1/x.jpg', 400)).toBe(
      'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_400/v1/x.jpg',
    );
    expect(optimizedImage('https://example.com/x.jpg', 400)).toBe('https://example.com/x.jpg');
  });
  it('injects escaped meta tags and safe JSON-LD', () => {
    const html = renderIndexHtml(
      '<html><head><title>Old</title><meta name="description" content="old" /></head><body></body></html>',
      { title: 'A <b>"Laptop"</b>', description: 'Desc & more', image: 'https://x.test/i.jpg', jsonLd: [{ name: '</script><script>alert(1)</script>' }] },
      '/product/a',
    );
    expect(html).toContain('<title>A &lt;b&gt;&quot;Laptop&quot;&lt;/b&gt;</title>');
    expect(html).toContain('content="Desc &amp; more"');
    expect(html).toContain('<link rel="canonical" href="http://localhost:5173/product/a" />');
    expect(html).toContain('og:image');
    expect(html).not.toContain('</script><script>alert(1)');
  });
});
