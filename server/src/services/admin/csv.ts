/** Minimal RFC 4180 CSV parsing/serialising (quoted fields, escaped quotes, CRLF/LF, BOM). */

/** Byte-order mark: written so Excel opens UTF-8 (₦, accents) correctly; stripped on import. */
const BOM = String.fromCharCode(0xfeff);

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const s = text.replace(new RegExp(`^${BOM}`), '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
      continue;
    }
    if (c === '"' && field === '') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

/**
 * Neutralises spreadsheet formula injection: cells starting with = + - @ (or tab/CR) are
 * prefixed with an apostrophe so Excel/Sheets treat them as text.
 */
function safeCell(v: string): string {
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
}

export function toCsv(rows: (string | number | boolean | null | undefined)[][]): string {
  return (
    BOM + // BOM so Excel opens UTF-8 (₦, accents) correctly
    rows
      .map((r) =>
        r
          .map((v) => {
            const s = safeCell(v === null || v === undefined ? '' : String(v));
            return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
          })
          .join(','),
      )
      .join('\r\n') +
    '\r\n'
  );
}

export const IMPORT_COLUMNS = [
  'sku', 'title', 'brand', 'category_slugs', 'regular_price', 'sale_price', 'cost_price', 'stock', 'low_stock_threshold',
  'condition', 'type', 'warranty', 'short_description', 'description', 'image_urls', 'tags', 'published', 'featured',
] as const;
