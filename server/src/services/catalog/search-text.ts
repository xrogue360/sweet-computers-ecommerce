/** Pure text helpers for search (no DB/env imports, so seeds and scripts can use them). */

/**
 * Lower-cases and removes in-word punctuation so hyphenated spellings line up:
 * "Wi-Fi" → "wifi", "AX-1800" → "ax1800", "15.6" → "156".
 */
export function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/(\p{L}|\p{N})[-./'](?=\p{L}|\p{N})/gu, '$1')
    .replace(/[^\p{L}\p{N}+#]+/gu, ' ')
    .trim();
}

/** Text stored in products.searchText (see denormalize.ts). */
export function buildSearchText(parts: (string | null | undefined)[]): string {
  return ` ${parts
    .filter(Boolean)
    .map((p) => normalizeText(p!))
    .join(' ')} `
    .replace(/\s+/g, ' ')
    .slice(0, 60_000);
}
