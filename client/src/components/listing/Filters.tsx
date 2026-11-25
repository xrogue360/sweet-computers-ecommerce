import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { X } from 'lucide-react';
import { ATTRIBUTE_PARAM_PREFIX, CONDITION_LABELS, type FacetsDTO } from '@shared/catalog';
import type { CategoryNode } from '@shared/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Stars } from '@/components/product/ProductBits';
import { toggleCsv, withParam } from '@/lib/catalog';
import { cn, formatNaira } from '@/lib/utils';

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="border-b py-4 first:pt-0 last:border-0">
      <legend className="mb-2.5 text-sm font-semibold">{title}</legend>
      <div className="space-y-1.5">{children}</div>
    </fieldset>
  );
}

function Check({ checked, onChange, label, count }: { checked: boolean; onChange: () => void; label: React.ReactNode; count?: number }) {
  return (
    <label className="flex cursor-pointer items-center gap-2.5 rounded-md py-1 text-sm hover:text-primary">
      <input type="checkbox" checked={checked} onChange={onChange} className="size-4 rounded border-input accent-[var(--primary)]" />
      <span className="flex-1">{label}</span>
      {count !== undefined && <span className="text-xs text-muted-foreground">{count}</span>}
    </label>
  );
}

function PriceRange({ facets }: { facets: FacetsDTO }) {
  const [params, setParams] = useSearchParams();
  const [min, setMin] = useState(params.get('minPrice') ?? '');
  const [max, setMax] = useState(params.get('maxPrice') ?? '');
  useEffect(() => {
    setMin(params.get('minPrice') ?? '');
    setMax(params.get('maxPrice') ?? '');
  }, [params]);
  const apply = (e: React.FormEvent) => {
    e.preventDefault();
    let next = withParam(params, 'minPrice', min.replace(/\D/g, ''));
    next = withParam(next, 'maxPrice', max.replace(/\D/g, ''));
    setParams(next);
  };
  return (
    <Group title="Price (₦)">
      <form onSubmit={apply} className="flex items-center gap-2">
        <Input aria-label="Minimum price" inputMode="numeric" placeholder={facets.price ? String(facets.price.min) : 'Min'} value={min} onChange={(e) => setMin(e.target.value)} className="h-9" />
        <span aria-hidden>–</span>
        <Input aria-label="Maximum price" inputMode="numeric" placeholder={facets.price ? String(facets.price.max) : 'Max'} value={max} onChange={(e) => setMax(e.target.value)} className="h-9" />
        <Button type="submit" size="sm" variant="outline">Go</Button>
      </form>
      {facets.price && (
        <p className="text-xs text-muted-foreground">
          {formatNaira(facets.price.min)} – {formatNaira(facets.price.max)}
        </p>
      )}
    </Group>
  );
}

export function Filters({
  facets,
  categoryTree,
  currentCategory,
}: {
  facets: FacetsDTO;
  categoryTree?: CategoryNode[];
  currentCategory?: string;
}) {
  const [params, setParams] = useSearchParams();
  const csv = (k: string) => (params.get(k) ?? '').split(',').filter(Boolean);
  const top = categoryTree?.find((c) => c.slug === currentCategory || c.children.some((s) => s.slug === currentCategory));
  const qs = (() => {
    const p = new URLSearchParams(params);
    p.delete('page');
    const s = p.toString();
    return s ? `?${s}` : '';
  })();

  return (
    <div>
      {categoryTree && (
        <Group title="Category">
          {top ? (
            <ul className="space-y-1 text-sm">
              <li>
                <Link to={`/category/${top.slug}${qs}`} className={cn('block py-1 hover:text-primary', currentCategory === top.slug && 'font-semibold text-primary')}>
                  All {top.name}
                </Link>
              </li>
              {top.children.map((c) => (
                <li key={c.id}>
                  <Link to={`/category/${c.slug}${qs}`} className={cn('block py-1 pl-3 hover:text-primary', currentCategory === c.slug && 'font-semibold text-primary')}>
                    {c.name}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <ul className="space-y-1 text-sm">
              {categoryTree.map((c) => (
                <li key={c.id}>
                  <Link to={`/category/${c.slug}${qs}`} className="block py-1 hover:text-primary">{c.name}</Link>
                </li>
              ))}
            </ul>
          )}
        </Group>
      )}

      <Group title="Availability">
        <Check checked={params.get('inStock') === '1'} onChange={() => setParams(withParam(params, 'inStock', params.get('inStock') === '1' ? null : '1'))} label="In stock only" />
      </Group>

      {facets.brands.length > 0 && (
        <Group title="Brand">
          {facets.brands.map((b) => (
            <Check key={b.slug} checked={csv('brand').includes(b.slug)} onChange={() => setParams(toggleCsv(params, 'brand', b.slug))} label={b.name} count={b.count} />
          ))}
        </Group>
      )}

      <PriceRange facets={facets} />

      <Group title="Customer rating">
        {[4, 3].map((r) => (
          <label key={r} className="flex cursor-pointer items-center gap-2.5 py-1 text-sm">
            <input
              type="radio"
              name="minRating"
              checked={params.get('minRating') === String(r)}
              onChange={() => setParams(withParam(params, 'minRating', String(r)))}
              className="size-4 accent-[var(--primary)]"
            />
            <Stars value={r} showCount={false} /> <span>&amp; up</span>
          </label>
        ))}
        {params.get('minRating') && (
          <button type="button" className="text-xs font-medium text-primary hover:underline" onClick={() => setParams(withParam(params, 'minRating', null))}>
            Any rating
          </button>
        )}
      </Group>

      {facets.conditions.length > 1 && (
        <Group title="Condition">
          {facets.conditions.map((c) => (
            <Check key={c.value} checked={csv('condition').includes(c.value)} onChange={() => setParams(toggleCsv(params, 'condition', c.value))} label={CONDITION_LABELS[c.value]} count={c.count} />
          ))}
        </Group>
      )}

      {facets.attributes.map((a) => {
        const key = `${ATTRIBUTE_PARAM_PREFIX}${a.key}`;
        return (
          <Group key={a.key} title={a.name}>
            {a.values.map((v) => (
              <Check key={v.value} checked={csv(key).includes(v.value)} onChange={() => setParams(toggleCsv(params, key, v.value))} label={v.value} count={v.count} />
            ))}
          </Group>
        );
      })}
    </div>
  );
}

/** Removable chips for every active filter. */
export function ActiveFilters({ facets }: { facets?: FacetsDTO }) {
  const [params, setParams] = useSearchParams();
  const chips: { label: string; remove: () => URLSearchParams }[] = [];
  const csv = (k: string) => (params.get(k) ?? '').split(',').filter(Boolean);
  for (const b of csv('brand')) chips.push({ label: facets?.brands.find((x) => x.slug === b)?.name ?? b, remove: () => toggleCsv(params, 'brand', b) });
  if (params.get('minPrice')) chips.push({ label: `From ${formatNaira(params.get('minPrice')!)}`, remove: () => withParam(params, 'minPrice', null) });
  if (params.get('maxPrice')) chips.push({ label: `Up to ${formatNaira(params.get('maxPrice')!)}`, remove: () => withParam(params, 'maxPrice', null) });
  if (params.get('inStock') === '1') chips.push({ label: 'In stock', remove: () => withParam(params, 'inStock', null) });
  if (params.get('minRating')) chips.push({ label: `${params.get('minRating')}★ & up`, remove: () => withParam(params, 'minRating', null) });
  for (const c of csv('condition')) chips.push({ label: CONDITION_LABELS[c as keyof typeof CONDITION_LABELS] ?? c, remove: () => toggleCsv(params, 'condition', c) });
  for (const [k] of params) {
    if (!k.startsWith(ATTRIBUTE_PARAM_PREFIX)) continue;
    for (const v of csv(k)) chips.push({ label: v, remove: () => toggleCsv(params, k, v) });
  }
  if (!chips.length) return null;
  const clearAll = () => {
    const keep = new URLSearchParams();
    for (const k of ['q', 'sort']) if (params.get(k)) keep.set(k, params.get(k)!);
    return keep;
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      {chips.map((c, i) => (
        <button key={i} type="button" onClick={() => setParams(c.remove())} className="inline-flex items-center gap-1 rounded-full border bg-secondary px-3 py-1 text-xs font-medium text-secondary-foreground hover:border-primary">
          {c.label} <X className="size-3" aria-label="Remove filter" />
        </button>
      ))}
      <button type="button" onClick={() => setParams(clearAll())} className="text-xs font-semibold text-primary hover:underline">
        Clear all
      </button>
    </div>
  );
}
