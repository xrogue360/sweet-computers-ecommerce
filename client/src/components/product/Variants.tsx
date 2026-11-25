import { useMemo, useState } from 'react';
import type { ProductDetailDTO, VariantDTO } from '@shared/catalog';
import { cn } from '@/lib/utils';

const OPTION_LABELS: Record<string, string> = {
  ram: 'Memory (RAM)',
  storage: 'Storage',
  processor: 'Processor',
  cpu: 'Processor',
  color: 'Colour',
  size: 'Size',
  configuration: 'Configuration',
};
export const optionLabel = (k: string) => OPTION_LABELS[k] ?? k.charAt(0).toUpperCase() + k.slice(1);

const matches = (v: VariantDTO, sel: Record<string, string>) => Object.entries(sel).every(([k, val]) => v.options[k] === val);

/** Variant selection state: starts on the first in-stock variant; picking an option keeps other picks when possible. */
export function useVariantSelection(product: ProductDetailDTO | undefined, initialSku?: string | null) {
  const initial = useMemo(() => {
    const vs = product?.variants ?? [];
    return (initialSku && vs.find((v) => v.sku === initialSku)) || vs.find((v) => v.stock.status !== 'out_of_stock') || vs[0] || null;
  }, [product, initialSku]);
  const [selected, setSelected] = useState<Record<string, string> | null>(null);
  const sel = selected ?? initial?.options ?? {};
  const variant = product?.variants.find((v) => matches(v, sel) && Object.keys(v.options).length === Object.keys(sel).length) ?? null;

  const pick = (key: string, value: string) => {
    if (!product) return;
    const next = { ...sel, [key]: value };
    const exact = product.variants.find((v) => matches(v, next));
    // If the combination doesn't exist, jump to the best variant that has the chosen value.
    const fallback =
      product.variants.find((v) => v.options[key] === value && v.stock.status !== 'out_of_stock') ??
      product.variants.find((v) => v.options[key] === value);
    setSelected(exact ? exact.options : fallback?.options ?? next);
  };
  return { selection: sel, variant, pick };
}

export function VariantPicker({
  product,
  selection,
  onPick,
}: {
  product: ProductDetailDTO;
  selection: Record<string, string>;
  onPick: (key: string, value: string) => void;
}) {
  if (!product.variants.length) return null;
  return (
    <div className="space-y-4">
      {product.optionKeys.map((key) => {
        const values = [...new Set(product.variants.map((v) => v.options[key]).filter((x): x is string => Boolean(x)))];
        return (
          <fieldset key={key}>
            <legend className="mb-2 text-sm font-medium">
              {optionLabel(key)}: <span className="font-semibold text-foreground">{selection[key] ?? '—'}</span>
            </legend>
            <div className="flex flex-wrap gap-2">
              {values.map((value) => {
                const others = Object.fromEntries(Object.entries(selection).filter(([k]) => k !== key));
                const candidate = product.variants.find((v) => v.options[key] === value && matches(v, others));
                const unavailable = !candidate;
                const soldOut = candidate?.stock.status === 'out_of_stock';
                const active = selection[key] === value;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => onPick(key, value)}
                    aria-pressed={active}
                    title={unavailable ? 'Not available with your other selections' : soldOut ? 'Out of stock' : undefined}
                    className={cn(
                      'min-h-10 rounded-lg border px-3.5 py-2 text-sm font-medium transition-colors hover:border-primary',
                      active ? 'border-primary bg-primary/5 text-primary ring-1 ring-primary' : 'bg-card',
                      (unavailable || soldOut) && !active && 'text-muted-foreground',
                      soldOut && 'line-through decoration-1',
                      unavailable && 'border-dashed',
                    )}
                  >
                    {value}
                    {soldOut && <span className="sr-only"> (out of stock)</span>}
                  </button>
                );
              })}
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}
