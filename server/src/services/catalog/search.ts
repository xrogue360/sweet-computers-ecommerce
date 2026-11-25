import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { buildSearchText, normalizeText } from './search-text';

/**
 * Pragmatic search for a small/medium catalog on shared hosting (no Elasticsearch):
 *  - every token must appear in products.searchText — a punctuation-insensitive blob of title, brand,
 *    category names, product/variant SKUs and tags (LIKE, case-insensitive collation);
 *  - results are ranked in-process (exact SKU > title prefix > title word > brand/category);
 *  - typo tolerance: when a token matches nothing, it is corrected to the closest vocabulary
 *    term (edit distance ≤ 1 for short words, ≤ 2 for longer) built from titles, brands and categories.
 */

const STOP = new Set(['the', 'and', 'for', 'with', 'a', 'an', 'of', 'in']);

export { normalizeText, buildSearchText };

export function tokenize(q: string): string[] {
  return [...new Set(normalizeText(q).split(/\s+/).filter((t) => t.length > 0 && !STOP.has(t)))].slice(0, 8);
}

export function tokenWhere(token: string): Prisma.ProductWhereInput {
  return { searchText: { contains: token } };
}

export function searchWhere(tokens: string[]): Prisma.ProductWhereInput {
  return { AND: tokens.map(tokenWhere) };
}

/** Damerau–Levenshtein (optimal string alignment) distance with an early-exit bound. */
export function editDistance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2]![j - 2]! + 1);
      d[i]![j] = v;
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > max) return max + 1;
  }
  return d[a.length]![b.length]!;
}

let vocab: { at: number; terms: Map<string, number> } | null = null;
const VOCAB_TTL = 5 * 60_000;

/** Term → frequency, from published titles, brand and category names. Rebuilt every few minutes. */
async function vocabulary(): Promise<Map<string, number>> {
  if (vocab && Date.now() - vocab.at < VOCAB_TTL) return vocab.terms;
  const [products, brands, cats] = await Promise.all([
    prisma.product.findMany({ where: { isPublished: true }, select: { title: true }, take: 20_000 }),
    prisma.brand.findMany({ where: { isVisible: true }, select: { name: true } }),
    prisma.category.findMany({ where: { isVisible: true }, select: { name: true } }),
  ]);
  const terms = new Map<string, number>();
  for (const s of [...products.map((p) => p.title), ...brands.map((b) => b.name), ...cats.map((c) => c.name)]) {
    for (const t of tokenize(s)) if (t.length >= 3 && !/^\d+$/.test(t)) terms.set(t, (terms.get(t) ?? 0) + 1);
  }
  vocab = { at: Date.now(), terms };
  return terms;
}

export function invalidateSearchVocabulary() {
  vocab = null;
}

export function closestTerm(token: string, terms: Map<string, number>): string | null {
  if (token.length < 3 || /\d/.test(token)) return null; // don't "correct" model numbers / SKUs
  const max = token.length <= 5 ? 1 : 2;
  let best: { term: string; dist: number; freq: number } | null = null;
  for (const [term, freq] of terms) {
    if (term === token) return null;
    const dist = editDistance(token, term, max);
    if (dist > max) continue;
    if (!best || dist < best.dist || (dist === best.dist && freq > best.freq)) best = { term, dist, freq };
  }
  return best?.term ?? null;
}

/**
 * Given tokens that produced no results, correct the ones that match nothing on their own.
 * Returns corrected tokens, or null when no correction is possible.
 */
export async function correctTokens(tokens: string[], baseWhere: Prisma.ProductWhereInput): Promise<string[] | null> {
  const terms = await vocabulary();
  let changed = false;
  const out: string[] = [];
  for (const t of tokens) {
    const hits = await prisma.product.count({ where: { AND: [baseWhere, tokenWhere(t)] } });
    if (hits > 0) {
      out.push(t);
      continue;
    }
    const fix = closestTerm(t, terms);
    if (fix) {
      out.push(fix);
      changed = true;
    } else out.push(t);
  }
  return changed ? out : null;
}

/** Relevance score for ranking a matched product. */
export function scoreProduct(
  p: { title: string; sku: string; brand: { name: string } | null; salesCount: number },
  tokens: string[],
  rawQuery: string,
): number {
  const title = normalizeText(p.title);
  const sku = normalizeText(p.sku);
  const brand = normalizeText(p.brand?.name ?? '');
  const q = normalizeText(rawQuery);
  let s = 0;
  if (sku === q) s += 1000;
  if (title === q) s += 500;
  if (title.startsWith(q)) s += 120;
  else if (title.includes(q)) s += 60;
  const words = title.split(' ');
  for (const t of tokens) {
    if (words.includes(t)) s += 25;
    else if (words.some((w) => w.startsWith(t))) s += 15;
    else if (title.includes(t)) s += 8;
    if (brand === t || brand.startsWith(t)) s += 12;
    if (sku.includes(t)) s += 10;
  }
  return s + Math.log10(1 + p.salesCount);
}
