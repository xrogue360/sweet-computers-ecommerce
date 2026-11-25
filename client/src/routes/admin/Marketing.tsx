import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowDown, ArrowUp, Download, Eye, EyeOff, Image as ImageIcon, Mail, Pencil, Percent, Plus, Search, Tag, Trash2, X } from 'lucide-react';
import { ConfirmDialog, Pager, PageHeader, SearchInput, Switch, Table, Td, Th, selectCls, textareaCls } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/input';
import { Alert, Badge, Card, EmptyState, Skeleton } from '@/components/ui/misc';
import { api, ApiError } from '@/lib/api';
import { cn, formatNaira } from '@/lib/utils';
import { ImageField } from '@/components/admin/ImageUpload';

type Errors = Record<string, string[]>;
const errOf = (e: unknown): Errors => (e instanceof ApiError && e.fields ? e.fields : { _: [(e as Error).message] });
const toLocal = (d: string | null) => (d ? new Date(d).toISOString().slice(0, 16) : '');
const when = (d: string | null) => (d ? new Date(d).toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

function FormErrors({ errors }: { errors: Errors }) {
  if (!Object.keys(errors).length) return null;
  return <Alert variant="error">{errors._?.[0] ?? Object.entries(errors).map(([k, v]) => `${k}: ${v[0]}`).join(' · ')}</Alert>;
}

function useMarketingMutation<V>(fn: (v: V) => Promise<unknown>, key: string, msg: string, onDone?: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      toast.success(msg);
      qc.invalidateQueries({ queryKey: ['admin', key] });
      qc.invalidateQueries({ queryKey: ['cart'] });
      qc.invalidateQueries({ queryKey: ['catalog'] });
      onDone?.();
    },
    onError: (e) => toast.error(e.message),
  });
}

function status(active: boolean, starts: string | null, ends: string | null) {
  const now = Date.now();
  if (!active) return <Badge variant="muted">Off</Badge>;
  if (starts && new Date(starts).getTime() > now) return <Badge variant="warning">Scheduled</Badge>;
  if (ends && new Date(ends).getTime() <= now) return <Badge variant="muted">Ended</Badge>;
  return <Badge variant="success">Live</Badge>;
}

// ───────────── Coupons ─────────────

interface Coupon {
  id: string; code: string; description: string | null; discountType: 'PERCENTAGE' | 'FIXED' | 'FREE_SHIPPING'; value: string; maxDiscount: string | null;
  minSpend: string | null; usageLimit: number | null; perCustomerLimit: number | null; usedCount: number; startsAt: string | null; expiresAt: string | null;
  isActive: boolean; stackable: boolean; _count: { redemptions: number };
}

function CouponDialog({ coupon, onClose }: { coupon: Coupon | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    code: coupon?.code ?? '', description: coupon?.description ?? '', discountType: coupon?.discountType ?? 'PERCENTAGE', value: coupon?.value ?? '',
    maxDiscount: coupon?.maxDiscount ?? '', minSpend: coupon?.minSpend ?? '', usageLimit: coupon?.usageLimit?.toString() ?? '',
    perCustomerLimit: coupon?.perCustomerLimit?.toString() ?? '', startsAt: toLocal(coupon?.startsAt ?? null), expiresAt: toLocal(coupon?.expiresAt ?? null),
    isActive: coupon?.isActive ?? true, stackable: coupon?.stackable ?? false,
  });
  const [errors, setErrors] = useState<Errors>({});
  const m = useMutation({
    mutationFn: () => {
      const body = { ...f, value: f.discountType === 'FREE_SHIPPING' ? 0 : f.value };
      return coupon ? api(`/admin/coupons/${coupon.id}`, { method: 'PUT', body }) : api('/admin/coupons', { method: 'POST', body });
    },
    onSuccess: () => { toast.success('Coupon saved'); qc.invalidateQueries({ queryKey: ['admin', 'coupons'] }); onClose(); },
    onError: (e) => setErrors(errOf(e)),
  });
  const set = (k: keyof typeof f, v: string | boolean) => setF({ ...f, [k]: v });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Coupon" className="max-w-xl">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); setErrors({}); m.mutate(); }} noValidate>
          <h2 className="text-lg font-semibold">{coupon ? `Edit ${coupon.code}` : 'New coupon'}</h2>
          <FormErrors errors={errors} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="cp-code" label="Code" hint="Customers type this at checkout">{(a) => <Input {...a} value={f.code} onChange={(e) => set('code', e.target.value.toUpperCase())} />}</Field>
            <Field id="cp-type" label="Type">{(a) => (
              <select {...a} className={selectCls} value={f.discountType} onChange={(e) => set('discountType', e.target.value)}>
                <option value="PERCENTAGE">Percentage off</option><option value="FIXED">Fixed amount off (₦)</option><option value="FREE_SHIPPING">Free delivery</option>
              </select>
            )}</Field>
            {f.discountType !== 'FREE_SHIPPING' && <Field id="cp-val" label={f.discountType === 'PERCENTAGE' ? 'Percent (1–100)' : 'Amount (₦)'}>{(a) => <Input {...a} inputMode="decimal" value={f.value} onChange={(e) => set('value', e.target.value)} />}</Field>}
            {f.discountType === 'PERCENTAGE' && <Field id="cp-max" label="Maximum discount (₦, optional)">{(a) => <Input {...a} inputMode="decimal" value={f.maxDiscount} onChange={(e) => set('maxDiscount', e.target.value)} />}</Field>}
            <Field id="cp-min" label="Minimum spend (₦, optional)">{(a) => <Input {...a} inputMode="decimal" value={f.minSpend} onChange={(e) => set('minSpend', e.target.value)} />}</Field>
            <Field id="cp-lim" label="Total uses allowed (optional)">{(a) => <Input {...a} inputMode="numeric" value={f.usageLimit} onChange={(e) => set('usageLimit', e.target.value)} />}</Field>
            <Field id="cp-per" label="Uses per customer (optional)">{(a) => <Input {...a} inputMode="numeric" value={f.perCustomerLimit} onChange={(e) => set('perCustomerLimit', e.target.value)} />}</Field>
            <Field id="cp-start" label="Starts (optional)">{(a) => <Input {...a} type="datetime-local" value={f.startsAt} onChange={(e) => set('startsAt', e.target.value)} />}</Field>
            <Field id="cp-end" label="Expires (optional)">{(a) => <Input {...a} type="datetime-local" value={f.expiresAt} onChange={(e) => set('expiresAt', e.target.value)} />}</Field>
          </div>
          <Field id="cp-desc" label="Internal note (optional)">{(a) => <Input {...a} value={f.description} onChange={(e) => set('description', e.target.value)} />}</Field>
          <div className="flex flex-wrap gap-6">
            <Switch checked={f.isActive} onChange={(v) => set('isActive', v)} label="Active" />
            <Switch checked={f.stackable} onChange={(v) => set('stackable', v)} label="Can combine with automatic promotions" />
          </div>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={m.isPending}>Save coupon</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Coupons() {
  const q = useQuery({ queryKey: ['admin', 'coupons'], queryFn: () => api<{ coupons: Coupon[] }>('/admin/coupons').then((r) => r.coupons) });
  const [editing, setEditing] = useState<Coupon | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Coupon | null>(null);
  const del = useMarketingMutation((id: string) => api(`/admin/coupons/${id}`, { method: 'DELETE' }), 'coupons', 'Coupon removed', () => setDeleting(null));
  return (
    <section>
      <PageHeader title="Coupons" description="Codes customers enter in the cart. Validated on the server; totals can never go below zero." actions={<Button size="sm" onClick={() => setEditing('new')}><Plus /> New coupon</Button>} />
      {q.isPending ? <Skeleton className="h-40" /> : q.isError ? <Alert variant="error">{q.error.message}</Alert> : q.data.length === 0 ? <EmptyState icon={Tag} title="No coupons yet" /> : (
        <Table caption="Coupons" minWidth={760}>
          <thead><tr><Th>Code</Th><Th>Discount</Th><Th>Conditions</Th><Th className="text-right">Used</Th><Th>Window</Th><Th>Status</Th><Th /></tr></thead>
          <tbody>
            {q.data.map((c) => (
              <tr key={c.id}>
                <Td className="font-mono font-semibold">{c.code}{c.stackable && <Badge className="ml-2">Stackable</Badge>}</Td>
                <Td>{c.discountType === 'PERCENTAGE' ? `${Number(c.value)}%${c.maxDiscount ? ` (max ${formatNaira(c.maxDiscount)})` : ''}` : c.discountType === 'FIXED' ? formatNaira(c.value) : 'Free delivery'}</Td>
                <Td className="text-xs">{c.minSpend ? `Min ${formatNaira(c.minSpend)}` : 'No minimum'}{c.perCustomerLimit ? ` · ${c.perCustomerLimit}/customer` : ''}</Td>
                <Td className="text-right tabular-nums">{c.usedCount}{c.usageLimit ? ` / ${c.usageLimit}` : ''}</Td>
                <Td className="text-xs">{when(c.startsAt)} → {when(c.expiresAt)}</Td>
                <Td>{status(c.isActive, c.startsAt, c.expiresAt)}</Td>
                <Td className="text-right">
                  <Button variant="ghost" size="icon" onClick={() => setEditing(c)} aria-label={`Edit ${c.code}`}><Pencil /></Button>
                  <Button variant="ghost" size="icon" onClick={() => setDeleting(c)} aria-label={`Delete ${c.code}`}><Trash2 /></Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {editing && <CouponDialog coupon={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog open={Boolean(deleting)} onOpenChange={(o) => !o && setDeleting(null)} title={`Remove coupon ${deleting?.code}?`} body="Unused coupons are deleted. Coupons already used on orders are switched off instead, so order history stays intact." confirmLabel="Remove" destructive loading={del.isPending} onConfirm={() => deleting && del.mutate(deleting.id)} />
    </section>
  );
}

// ───────────── Automatic promotions ─────────────

interface Promo {
  id: string; name: string; discountType: 'PERCENTAGE' | 'FIXED' | 'FREE_SHIPPING'; value: string; startsAt: string | null; endsAt: string | null;
  isActive: boolean; priority: number; products: { product: { id: string; title: string; sku: string } }[]; categories: { category: { id: string; name: string } }[];
}
interface PickerProduct { id: string; title: string; sku: string; isPublished: boolean }

function ProductPicker({ value, onChange, labels }: { value: string[]; onChange: (ids: string[]) => void; labels: Record<string, string> }) {
  const [q, setQ] = useState('');
  const results = useQuery({
    queryKey: ['admin', 'picker', q],
    queryFn: () => api<{ products: PickerProduct[] }>(`/admin/product-picker?q=${encodeURIComponent(q)}`).then((r) => r.products),
    enabled: q.trim().length >= 2,
  });
  const [names, setNames] = useState<Record<string, string>>(labels);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1">
        {value.map((id) => (
          <span key={id} className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-xs">
            {names[id] ?? id}
            <button type="button" onClick={() => onChange(value.filter((x) => x !== id))} aria-label={`Remove ${names[id] ?? id}`}><X className="size-3" /></button>
          </span>
        ))}
      </div>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input aria-label="Search products to add" placeholder="Search products by title or SKU" value={q} onChange={(e) => setQ(e.target.value)} className="h-10 pl-9" />
      </div>
      {results.data && results.data.length > 0 && (
        <ul className="max-h-40 overflow-y-auto rounded border text-sm">
          {results.data.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                disabled={value.includes(p.id)}
                className="flex w-full justify-between px-3 py-1.5 text-left hover:bg-muted disabled:opacity-50"
                onClick={() => { setNames({ ...names, [p.id]: p.title }); onChange([...value, p.id]); }}
              >
                <span className="truncate">{p.title}</span><span className="font-mono text-xs text-muted-foreground">{p.sku}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PromotionDialog({ promo, onClose }: { promo: Promo | null; onClose: () => void }) {
  const qc = useQueryClient();
  const cats = useQuery({ queryKey: ['admin', 'catalog-options'], queryFn: () => api<{ categories: { id: string; name: string; parentId: string | null }[] }>('/admin/catalog-options') });
  const [f, setF] = useState({
    name: promo?.name ?? '', discountType: promo?.discountType ?? 'PERCENTAGE', value: promo?.value ?? '', startsAt: toLocal(promo?.startsAt ?? null),
    endsAt: toLocal(promo?.endsAt ?? null), isActive: promo?.isActive ?? true, priority: String(promo?.priority ?? 0),
    productIds: promo?.products.map((p) => p.product.id) ?? [], categoryIds: promo?.categories.map((c) => c.category.id) ?? [],
  });
  const [errors, setErrors] = useState<Errors>({});
  const m = useMutation({
    mutationFn: () => {
      const body = { ...f, value: f.discountType === 'FREE_SHIPPING' ? 0 : f.value };
      return promo ? api(`/admin/promotions/${promo.id}`, { method: 'PUT', body }) : api('/admin/promotions', { method: 'POST', body });
    },
    onSuccess: () => { toast.success('Promotion saved'); qc.invalidateQueries({ queryKey: ['admin', 'promotions'] }); qc.invalidateQueries({ queryKey: ['cart'] }); onClose(); },
    onError: (e) => setErrors(errOf(e)),
  });
  const tops = cats.data?.categories.filter((c) => !c.parentId) ?? [];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Automatic promotion">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); setErrors({}); m.mutate(); }} noValidate>
          <h2 className="text-lg font-semibold">{promo ? 'Edit promotion' : 'New automatic promotion'}</h2>
          <p className="text-sm text-muted-foreground">Applied automatically in the cart to matching products. If several apply to one item, only the best one is used.</p>
          <FormErrors errors={errors} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="pr-name" label="Name (shown to customers)">{(a) => <Input {...a} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Back-to-school laptop sale" />}</Field>
            <Field id="pr-type" label="Type">{(a) => (
              <select {...a} className={selectCls} value={f.discountType} onChange={(e) => setF({ ...f, discountType: e.target.value as Promo['discountType'] })}>
                <option value="PERCENTAGE">Percentage off</option><option value="FIXED">Amount off each item (₦)</option><option value="FREE_SHIPPING">Free delivery</option>
              </select>
            )}</Field>
            {f.discountType !== 'FREE_SHIPPING' && <Field id="pr-val" label={f.discountType === 'PERCENTAGE' ? 'Percent (1–100)' : 'Amount per item (₦)'}>{(a) => <Input {...a} inputMode="decimal" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} />}</Field>}
            <Field id="pr-pri" label="Priority" hint="Higher wins a tie">{(a) => <Input {...a} inputMode="numeric" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })} />}</Field>
            <Field id="pr-start" label="Starts (optional)">{(a) => <Input {...a} type="datetime-local" value={f.startsAt} onChange={(e) => setF({ ...f, startsAt: e.target.value })} />}</Field>
            <Field id="pr-end" label="Ends (optional)">{(a) => <Input {...a} type="datetime-local" value={f.endsAt} onChange={(e) => setF({ ...f, endsAt: e.target.value })} />}</Field>
          </div>
          <fieldset>
            <legend className="mb-1 text-sm font-medium">Categories (includes their subcategories)</legend>
            <div className="grid max-h-36 grid-cols-2 gap-1 overflow-y-auto rounded border p-2 text-sm sm:grid-cols-3">
              {tops.flatMap((t) => [t, ...(cats.data?.categories.filter((c) => c.parentId === t.id) ?? [])]).map((c) => (
                <label key={c.id} className={cn('flex items-center gap-1.5', c.parentId && 'pl-3 text-muted-foreground')}>
                  <input type="checkbox" checked={f.categoryIds.includes(c.id)} onChange={(e) => setF({ ...f, categoryIds: e.target.checked ? [...f.categoryIds, c.id] : f.categoryIds.filter((x) => x !== c.id) })} /> {c.name}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-1 text-sm font-medium">Specific products</legend>
            <ProductPicker value={f.productIds} onChange={(ids) => setF({ ...f, productIds: ids })} labels={Object.fromEntries((promo?.products ?? []).map((p) => [p.product.id, p.product.title]))} />
          </fieldset>
          <Switch checked={f.isActive} onChange={(v) => setF({ ...f, isActive: v })} label="Active" />
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={m.isPending}>Save promotion</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Promotions() {
  const q = useQuery({ queryKey: ['admin', 'promotions'], queryFn: () => api<{ promotions: Promo[] }>('/admin/promotions').then((r) => r.promotions) });
  const [editing, setEditing] = useState<Promo | 'new' | null>(null);
  const del = useMarketingMutation((id: string) => api(`/admin/promotions/${id}`, { method: 'DELETE' }), 'promotions', 'Promotion deleted');
  return (
    <section>
      <PageHeader title="Automatic promotions" description="Product and category campaigns — no code needed. Coupons marked non-stackable can’t be used on top of these." actions={<Button size="sm" onClick={() => setEditing('new')}><Plus /> New promotion</Button>} />
      {q.isPending ? <Skeleton className="h-40" /> : q.isError ? <Alert variant="error">{q.error.message}</Alert> : q.data.length === 0 ? <EmptyState icon={Percent} title="No promotions yet" /> : (
        <Table caption="Promotions" minWidth={720}>
          <thead><tr><Th>Name</Th><Th>Discount</Th><Th>Applies to</Th><Th>Window</Th><Th>Status</Th><Th /></tr></thead>
          <tbody>
            {q.data.map((p) => (
              <tr key={p.id}>
                <Td className="font-medium">{p.name}</Td>
                <Td>{p.discountType === 'PERCENTAGE' ? `${Number(p.value)}%` : p.discountType === 'FIXED' ? `${formatNaira(p.value)} each` : 'Free delivery'}</Td>
                <Td className="max-w-xs text-xs">{[...p.categories.map((c) => c.category.name), ...p.products.map((x) => x.product.title)].join(', ')}</Td>
                <Td className="text-xs">{when(p.startsAt)} → {when(p.endsAt)}</Td>
                <Td>{status(p.isActive, p.startsAt, p.endsAt)}</Td>
                <Td className="text-right">
                  <Button variant="ghost" size="icon" onClick={() => setEditing(p)} aria-label={`Edit ${p.name}`}><Pencil /></Button>
                  <Button variant="ghost" size="icon" onClick={() => del.mutate(p.id)} aria-label={`Delete ${p.name}`}><Trash2 /></Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {editing && <PromotionDialog promo={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

// ───────────── Banners ─────────────

interface Banner {
  id: string; placement: 'HERO' | 'HOME_PROMO' | 'CATEGORY'; title: string; subtitle: string | null; imageUrl: string | null; mobileImageUrl: string | null;
  ctaLabel: string | null; ctaUrl: string | null; secondaryCtaLabel: string | null; secondaryCtaUrl: string | null; sortOrder: number; isActive: boolean;
  startsAt: string | null; endsAt: string | null;
}

function BannerDialog({ banner, onClose }: { banner: Banner | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    placement: banner?.placement ?? 'HERO', title: banner?.title ?? '', subtitle: banner?.subtitle ?? '', imageUrl: banner?.imageUrl ?? '',
    mobileImageUrl: banner?.mobileImageUrl ?? '', ctaLabel: banner?.ctaLabel ?? '', ctaUrl: banner?.ctaUrl ?? '', secondaryCtaLabel: banner?.secondaryCtaLabel ?? '',
    secondaryCtaUrl: banner?.secondaryCtaUrl ?? '', sortOrder: String(banner?.sortOrder ?? 0), isActive: banner?.isActive ?? true,
    startsAt: toLocal(banner?.startsAt ?? null), endsAt: toLocal(banner?.endsAt ?? null),
  });
  const [errors, setErrors] = useState<Errors>({});
  const m = useMutation({
    mutationFn: () => (banner ? api(`/admin/banners/${banner.id}`, { method: 'PUT', body: f }) : api('/admin/banners', { method: 'POST', body: f })),
    onSuccess: () => { toast.success('Banner saved'); qc.invalidateQueries({ queryKey: ['admin', 'banners'] }); qc.invalidateQueries({ queryKey: ['catalog', 'home'] }); onClose(); },
    onError: (e) => setErrors(errOf(e)),
  });
  const text = (k: keyof typeof f, label: string, hint?: string) => (
    <Field id={`bn-${k}`} label={label} hint={hint}>{(a) => <Input {...a} value={f[k] as string} onChange={(e) => setF({ ...f, [k]: e.target.value })} />}</Field>
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Banner">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); setErrors({}); m.mutate(); }} noValidate>
          <h2 className="text-lg font-semibold">{banner ? 'Edit banner' : 'New banner'}</h2>
          <FormErrors errors={errors} />
          <Field id="bn-place" label="Placement">{(a) => (
            <select {...a} className={selectCls} value={f.placement} onChange={(e) => setF({ ...f, placement: e.target.value as Banner['placement'] })}>
              <option value="HERO">Homepage hero carousel</option><option value="HOME_PROMO">Homepage promo strip</option>
            </select>
          )}</Field>
          {text('title', 'Headline')}
          <Field id="bn-sub" label="Subtitle (optional)">{(a) => <textarea {...a} rows={2} className={textareaCls} value={f.subtitle} onChange={(e) => setF({ ...f, subtitle: e.target.value })} />}</Field>
          <Field id="bn-imageUrl" label="Image (optional)" hint="Wide image, shown on desktop">{(a) => <ImageField inputProps={a} value={f.imageUrl} onChange={(v) => setF({ ...f, imageUrl: v })} maxSide={2000} />}</Field>
          <Field id="bn-mobileImageUrl" label="Mobile image (optional)">{(a) => <ImageField inputProps={a} value={f.mobileImageUrl} onChange={(v) => setF({ ...f, mobileImageUrl: v })} maxSide={1000} />}</Field>
          <div className="grid gap-3 sm:grid-cols-2">
            {text('ctaLabel', 'Button label')}
            {text('ctaUrl', 'Button link', '/category/… or https://…')}
            {text('secondaryCtaLabel', 'Second button label (optional)')}
            {text('secondaryCtaUrl', 'Second button link')}
            {text('sortOrder', 'Order', 'Lower shows first')}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="bn-start" label="Show from (optional)">{(a) => <Input {...a} type="datetime-local" value={f.startsAt} onChange={(e) => setF({ ...f, startsAt: e.target.value })} />}</Field>
            <Field id="bn-end" label="Show until (optional)">{(a) => <Input {...a} type="datetime-local" value={f.endsAt} onChange={(e) => setF({ ...f, endsAt: e.target.value })} />}</Field>
          </div>
          <Switch checked={f.isActive} onChange={(v) => setF({ ...f, isActive: v })} label="Active" />
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={m.isPending}>Save banner</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Banners() {
  const q = useQuery({ queryKey: ['admin', 'banners'], queryFn: () => api<{ banners: Banner[] }>('/admin/banners').then((r) => r.banners) });
  const [editing, setEditing] = useState<Banner | 'new' | null>(null);
  const del = useMarketingMutation((id: string) => api(`/admin/banners/${id}`, { method: 'DELETE' }), 'banners', 'Banner deleted');
  return (
    <section>
      <PageHeader title="Banners" description="The homepage hero carousel shows active hero banners in order; without any, the brand hero is shown." actions={<Button size="sm" onClick={() => setEditing('new')}><Plus /> New banner</Button>} />
      {q.isPending ? <Skeleton className="h-40" /> : q.isError ? <Alert variant="error">{q.error.message}</Alert> : q.data.length === 0 ? <EmptyState icon={ImageIcon} title="No banners yet" /> : (
        <Table caption="Banners" minWidth={640}>
          <thead><tr><Th>Headline</Th><Th>Placement</Th><Th className="text-right">Order</Th><Th>Window</Th><Th>Status</Th><Th /></tr></thead>
          <tbody>
            {q.data.map((b) => (
              <tr key={b.id}>
                <Td className="font-medium">{b.title}</Td>
                <Td>{b.placement === 'HERO' ? 'Hero' : b.placement === 'HOME_PROMO' ? 'Promo strip' : 'Category'}</Td>
                <Td className="text-right">{b.sortOrder}</Td>
                <Td className="text-xs">{when(b.startsAt)} → {when(b.endsAt)}</Td>
                <Td>{status(b.isActive, b.startsAt, b.endsAt)}</Td>
                <Td className="text-right">
                  <Button variant="ghost" size="icon" onClick={() => setEditing(b)} aria-label={`Edit ${b.title}`}><Pencil /></Button>
                  <Button variant="ghost" size="icon" onClick={() => del.mutate(b.id)} aria-label={`Delete ${b.title}`}><Trash2 /></Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {editing && <BannerDialog banner={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

// ───────────── Homepage sections ─────────────

interface HomeSection {
  id: string; key: string; title: string; isVisible: boolean; sortOrder: number;
  config: { productIds?: string[]; categorySlugs?: string[]; limit?: number; items?: { title: string; text: string; icon?: string }[] } | null;
}
const PRODUCT_SECTIONS = ['featured', 'latest', 'best_sellers', 'special_offers', 'laptops', 'accessories', 'networking'];

function SectionDialog({ section, onClose }: { section: HomeSection; onClose: () => void }) {
  const qc = useQueryClient();
  const cfg = section.config ?? {};
  const [title, setTitle] = useState(section.title);
  const [productIds, setProductIds] = useState<string[]>(cfg.productIds ?? []);
  const [limit, setLimit] = useState(String(cfg.limit ?? ''));
  const [items, setItems] = useState(cfg.items ?? []);
  const [errors, setErrors] = useState<Errors>({});
  const labels = useQuery({
    queryKey: ['admin', 'picker-ids', productIds.join(',')],
    queryFn: () => api<{ products: PickerProduct[] }>(`/admin/product-picker?ids=${productIds.join(',')}`).then((r) => Object.fromEntries(r.products.map((p) => [p.id, p.title]))),
    enabled: productIds.length > 0,
  });
  const m = useMutation({
    mutationFn: () =>
      api(`/admin/home-sections/${section.id}`, {
        method: 'PUT',
        body: {
          title, isVisible: section.isVisible, sortOrder: section.sortOrder,
          config: {
            ...(productIds.length ? { productIds } : {}),
            ...(cfg.categorySlugs ? { categorySlugs: cfg.categorySlugs } : {}),
            ...(limit ? { limit: Number(limit) } : {}),
            ...(section.key === 'why_us' ? { items: items.filter((i) => i.title.trim() && i.text.trim()) } : {}),
          },
        },
      }),
    onSuccess: () => { toast.success('Section saved'); qc.invalidateQueries({ queryKey: ['admin', 'home-sections'] }); qc.invalidateQueries({ queryKey: ['catalog', 'home'] }); onClose(); },
    onError: (e) => setErrors(errOf(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Homepage section">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); setErrors({}); m.mutate(); }} noValidate>
          <h2 className="text-lg font-semibold">Edit section</h2>
          <FormErrors errors={errors} />
          <Field id="hs-title" label="Heading">{(a) => <Input {...a} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
          {PRODUCT_SECTIONS.includes(section.key) && (
            <>
              <Field id="hs-limit" label="How many products (optional, default 8)">{(a) => <Input {...a} inputMode="numeric" value={limit} onChange={(e) => setLimit(e.target.value)} />}</Field>
              <fieldset>
                <legend className="mb-1 text-sm font-medium">Hand-picked products (optional — replaces the automatic selection)</legend>
                {labels.data || productIds.length === 0 ? <ProductPicker value={productIds} onChange={setProductIds} labels={labels.data ?? {}} /> : <Skeleton className="h-10" />}
              </fieldset>
            </>
          )}
          {section.key === 'why_us' && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Reasons to shop with you (up to 6). Only true statements — this section stays hidden until you add some.</legend>
              {items.map((it, i) => (
                <div key={i} className="grid gap-2 rounded border p-2 sm:grid-cols-[1fr_2fr_120px_auto]">
                  <Input aria-label={`Reason ${i + 1} title`} placeholder="Title" value={it.title} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
                  <Input aria-label={`Reason ${i + 1} text`} placeholder="Short explanation" value={it.text} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
                  <select aria-label={`Reason ${i + 1} icon`} className={cn(selectCls, 'h-10')} value={it.icon ?? ''} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, icon: e.target.value || undefined } : x)))}>
                    <option value="">Badge</option><option value="truck">Delivery</option><option value="shield">Warranty</option><option value="support">Support</option><option value="payment">Payment</option><option value="genuine">Genuine</option><option value="repair">Repair</option>
                  </select>
                  <Button type="button" variant="ghost" size="icon" onClick={() => setItems(items.filter((_, j) => j !== i))} aria-label={`Remove reason ${i + 1}`}><Trash2 /></Button>
                </div>
              ))}
              {items.length < 6 && <Button type="button" variant="outline" size="sm" onClick={() => setItems([...items, { title: '', text: '' }])}><Plus /> Add reason</Button>}
            </fieldset>
          )}
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={m.isPending}>Save</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function HomeSections() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'home-sections'], queryFn: () => api<{ sections: HomeSection[] }>('/admin/home-sections').then((r) => r.sections) });
  const [editing, setEditing] = useState<HomeSection | null>(null);
  const save = useMutation({
    mutationFn: async (rows: HomeSection[]) => {
      for (const s of rows) await api(`/admin/home-sections/${s.id}`, { method: 'PUT', body: { title: s.title, isVisible: s.isVisible, sortOrder: s.sortOrder, config: s.config ?? {} } });
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin', 'home-sections'] }); qc.invalidateQueries({ queryKey: ['catalog', 'home'] }); },
    onError: (e) => toast.error(e.message),
  });
  if (q.isPending) return <Skeleton className="h-40" />;
  if (q.isError) return <Alert variant="error">{q.error.message}</Alert>;
  const rows = q.data;
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= rows.length) return;
    const copy = rows.map((r) => ({ ...r }));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
    save.mutate(copy.map((r, k) => ({ ...r, sortOrder: k })).filter((r, k) => r.sortOrder !== rows[k]?.sortOrder || r.id !== rows[k]?.id));
  };
  return (
    <section>
      <PageHeader title="Homepage sections" description="Show, hide and reorder homepage sections. Empty product rows hide themselves automatically." />
      <Table caption="Homepage sections" minWidth={560}>
        <thead><tr><Th>Section</Th><Th>Customised</Th><Th>Visible</Th><Th className="text-right">Actions</Th></tr></thead>
        <tbody>
          {rows.map((s, i) => (
            <tr key={s.id} className={cn(!s.isVisible && 'text-muted-foreground')}>
              <Td className="font-medium">{s.title}<span className="block font-mono text-xs text-muted-foreground">{s.key}</span></Td>
              <Td className="text-xs">{s.config?.productIds?.length ? `${s.config.productIds.length} hand-picked` : s.config?.items?.length ? `${s.config.items.length} reasons` : '—'}</Td>
              <Td><Badge variant={s.isVisible ? 'success' : 'muted'}>{s.isVisible ? 'Visible' : 'Hidden'}</Badge></Td>
              <Td className="text-right">
                <Button variant="ghost" size="icon" onClick={() => move(i, -1)} aria-label={`Move ${s.title} up`}><ArrowUp /></Button>
                <Button variant="ghost" size="icon" onClick={() => move(i, 1)} aria-label={`Move ${s.title} down`}><ArrowDown /></Button>
                <Button variant="ghost" size="icon" onClick={() => save.mutate([{ ...s, isVisible: !s.isVisible }])} aria-label={s.isVisible ? `Hide ${s.title}` : `Show ${s.title}`}>{s.isVisible ? <Eye /> : <EyeOff />}</Button>
                {s.key !== 'hero' && <Button variant="ghost" size="icon" onClick={() => setEditing(s)} aria-label={`Edit ${s.title}`}><Pencil /></Button>}
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
      {editing && <SectionDialog section={editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

export function Marketing() {
  const tabs = ['Coupons', 'Promotions', 'Banners', 'Homepage'] as const;
  const [tab, setTab] = useState<(typeof tabs)[number]>('Coupons');
  return (
    <div className="space-y-6">
      <div role="tablist" aria-label="Marketing" className="flex gap-1 overflow-x-auto border-b">
        {tabs.map((t) => (
          <button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => setTab(t)} className={cn('-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-semibold', tab === t ? 'border-primary text-primary' : 'border-transparent text-muted-foreground')}>
            {t}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === 'Coupons' && <Coupons />}
        {tab === 'Promotions' && <Promotions />}
        {tab === 'Banners' && <Banners />}
        {tab === 'Homepage' && <HomeSections />}
      </div>
    </div>
  );
}

// ───────────── Newsletter ─────────────

interface Subscriber { id: string; email: string; source: string | null; createdAt: string; unsubscribedAt: string | null }

export function Newsletter() {
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('active');
  const [page, setPage] = useState(1);
  const list = useQuery({
    queryKey: ['admin', 'newsletter', q, statusFilter, page],
    queryFn: () => api<{ subscribers: Subscriber[]; total: number; active: number; page: number; pageCount: number }>(`/admin/newsletter?q=${encodeURIComponent(q)}&status=${statusFilter}&page=${page}`),
  });
  const unsub = useMutation({
    mutationFn: (id: string) => api(`/admin/newsletter/${id}/unsubscribe`, { method: 'POST' }),
    onSuccess: () => { toast.success('Unsubscribed'); qc.invalidateQueries({ queryKey: ['admin', 'newsletter'] }); },
    onError: (e) => toast.error(e.message),
  });
  const download = async () => {
    const res = await fetch('/api/admin/newsletter/export.csv', { credentials: 'same-origin' });
    if (!res.ok) return toast.error('Export failed');
    const url = URL.createObjectURL(await res.blob());
    Object.assign(document.createElement('a'), { href: url, download: `newsletter-${new Date().toISOString().slice(0, 10)}.csv` }).click();
    URL.revokeObjectURL(url);
  };
  return (
    <div>
      <PageHeader
        title="Newsletter subscribers"
        description={list.data ? `${list.data.active.toLocaleString('en-NG')} active subscribers. Export to send campaigns from your email tool; every welcome email includes an unsubscribe link.` : undefined}
        actions={<Button size="sm" variant="outline" onClick={download}><Download /> Export active (CSV)</Button>}
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search email" />
        <select aria-label="Status" className={cn(selectCls, 'h-10 w-auto')} value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
          <option value="active">Active</option><option value="unsubscribed">Unsubscribed</option><option value="all">All</option>
        </select>
      </div>
      {list.isPending ? <Skeleton className="h-60" /> : list.isError ? <Alert variant="error">{list.error.message}</Alert> : list.data.subscribers.length === 0 ? <EmptyState icon={Mail} title="No subscribers found" /> : (
        <>
          <Table caption="Subscribers" minWidth={560}>
            <thead><tr><Th>Email</Th><Th>Source</Th><Th>Subscribed</Th><Th>Status</Th><Th /></tr></thead>
            <tbody>
              {list.data.subscribers.map((s) => (
                <tr key={s.id}>
                  <Td>{s.email}</Td><Td>{s.source ?? '—'}</Td><Td>{when(s.createdAt)}</Td>
                  <Td><Badge variant={s.unsubscribedAt ? 'muted' : 'success'}>{s.unsubscribedAt ? 'Unsubscribed' : 'Active'}</Badge></Td>
                  <Td className="text-right">{!s.unsubscribedAt && <Button variant="ghost" size="sm" onClick={() => unsub.mutate(s.id)}>Unsubscribe</Button>}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Pager page={list.data.page} pageCount={list.data.pageCount} total={list.data.total} onPage={setPage} />
        </>
      )}
      <Card className="mt-4 p-4 text-xs text-muted-foreground">Sending bulk campaigns isn’t built in (it needs a dedicated email service to avoid spam limits on shared hosting).</Card>
    </div>
  );
}
