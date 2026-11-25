import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowDown, ArrowLeft, ArrowUp, ExternalLink, Plus, Trash2 } from 'lucide-react';
import { CONDITIONS, CONDITION_LABELS } from '@shared/catalog';
import { ConfirmDialog, PageHeader, Switch, selectCls, textareaCls } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Alert, Card, Skeleton } from '@/components/ui/misc';
import { hasPermission, useMe } from '@/hooks/useAuth';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { ImageUploadButton } from '@/components/admin/ImageUpload';

interface Options {
  categories: { id: string; name: string; slug: string; parentId: string | null; isVisible: boolean }[];
  brands: { id: string; name: string }[];
  attributes: { key: string; name: string }[];
  licenseProviders: { key: string; label: string; configured: boolean }[];
}

interface VariantForm {
  id?: string;
  sku: string;
  name: string;
  optionsText: string;
  regularPrice: string;
  salePrice: string;
  costPrice: string;
  stock: string;
  isActive: boolean;
}

interface Form {
  sku: string; title: string; slug: string; brandId: string; type: 'PHYSICAL' | 'DIGITAL'; condition: (typeof CONDITIONS)[number];
  shortDescription: string; description: string; regularPrice: string; salePrice: string; costPrice: string; warranty: string;
  weightKg: string; lengthCm: string; widthCm: string; heightCm: string; tags: string; isFeatured: boolean; isPublished: boolean;
  categoryIds: string[]; images: { url: string; alt: string; isScreenshot: boolean }[]; specifications: { group: string; label: string; value: string }[];
  attributes: Record<string, string>; videoUrl: string; seoTitle: string; seoDescription: string; softwareVersion: string;
  systemRequirements: string; licenseInfo: string; licenseProvider: string; stock: string; lowStockThreshold: string; trackInventory: boolean; variants: VariantForm[];
}

const EMPTY: Form = {
  sku: '', title: '', slug: '', brandId: '', type: 'PHYSICAL', condition: 'NEW', shortDescription: '', description: '', regularPrice: '',
  salePrice: '', costPrice: '', warranty: '', weightKg: '', lengthCm: '', widthCm: '', heightCm: '', tags: '', isFeatured: false,
  isPublished: false, categoryIds: [], images: [], specifications: [], attributes: {}, videoUrl: '', seoTitle: '', seoDescription: '',
  softwareVersion: '', systemRequirements: '', licenseInfo: '', licenseProvider: '', stock: '0', lowStockThreshold: '3', trackInventory: true, variants: [],
};

const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));

/* eslint-disable @typescript-eslint/no-explicit-any */
function fromApi(p: any): Form {
  return {
    sku: p.sku, title: p.title, slug: p.slug, brandId: p.brandId ?? '', type: p.type, condition: p.condition,
    shortDescription: s(p.shortDescription), description: s(p.description), regularPrice: s(p.regularPrice), salePrice: s(p.salePrice),
    costPrice: s(p.costPrice), warranty: s(p.warranty), weightKg: s(p.weightKg), lengthCm: s(p.lengthCm), widthCm: s(p.widthCm), heightCm: s(p.heightCm),
    tags: Array.isArray(p.tags) ? p.tags.join(', ') : '', isFeatured: p.isFeatured, isPublished: p.isPublished,
    categoryIds: p.categories.sort((a: any, b: any) => Number(b.isPrimary) - Number(a.isPrimary)).map((c: any) => c.categoryId),
    images: p.images.map((i: any) => ({ url: i.url, alt: s(i.alt), isScreenshot: i.isScreenshot })),
    specifications: Array.isArray(p.specifications) ? p.specifications : [],
    attributes: Object.fromEntries(p.attributes.map((a: any) => [a.attribute.key, a.value])),
    videoUrl: s(p.videoUrl), seoTitle: s(p.seoTitle), seoDescription: s(p.seoDescription), softwareVersion: s(p.softwareVersion),
    systemRequirements: s(p.systemRequirements), licenseInfo: s(p.licenseInfo), licenseProvider: s(p.licenseProvider),
    stock: s(p.inventory?.onHand ?? 0), lowStockThreshold: s(p.inventory?.lowStockThreshold ?? 3), trackInventory: p.inventory?.trackInventory ?? true,
    variants: p.variants.map((v: any) => ({
      id: v.id, sku: v.sku, name: v.name, optionsText: Object.entries(v.options ?? {}).map(([k, val]) => `${k}: ${val}`).join(', '),
      regularPrice: s(v.regularPrice), salePrice: s(v.salePrice), costPrice: s(v.costPrice), stock: s(v.inventory?.onHand ?? 0), isActive: v.isActive,
    })),
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

function parseOptions(text: string): Record<string, string> {
  return Object.fromEntries(
    text
      .split(',')
      .map((pair) => pair.split(':').map((x) => x.trim()))
      .filter((kv) => kv.length === 2 && kv[0] && kv[1])
      .map(([k, v]) => [k!.toLowerCase().replace(/\s+/g, '_'), v!]),
  );
}

function toPayload(f: Form) {
  const num = (v: string) => (v.trim() === '' ? null : Number(v));
  return {
    sku: f.sku, title: f.title, slug: f.slug || undefined, brandId: f.brandId || null, type: f.type, condition: f.condition,
    shortDescription: f.shortDescription, description: f.description, regularPrice: num(f.regularPrice) ?? 0, salePrice: num(f.salePrice),
    costPrice: num(f.costPrice), warranty: f.warranty, weightKg: num(f.weightKg), lengthCm: num(f.lengthCm), widthCm: num(f.widthCm),
    heightCm: num(f.heightCm), tags: f.tags.split(',').map((t) => t.trim()).filter(Boolean), isFeatured: f.isFeatured, isPublished: f.isPublished,
    categoryIds: f.categoryIds, images: f.images.filter((i) => i.url.trim()).map((i) => ({ ...i, alt: i.alt || null })),
    specifications: f.specifications.filter((sp) => sp.label.trim() && sp.value.trim()), attributes: f.attributes, videoUrl: f.videoUrl || null,
    seoTitle: f.seoTitle, seoDescription: f.seoDescription, softwareVersion: f.softwareVersion, systemRequirements: f.systemRequirements,
    licenseInfo: f.licenseInfo, licenseProvider: f.licenseProvider, stock: f.variants.length ? undefined : Number(f.stock || 0), lowStockThreshold: Number(f.lowStockThreshold || 0),
    trackInventory: f.trackInventory,
    variants: f.variants.map((v) => ({
      id: v.id, sku: v.sku, name: v.name, options: parseOptions(v.optionsText), regularPrice: Number(v.regularPrice || 0), salePrice: num(v.salePrice),
      costPrice: num(v.costPrice), stock: Number(v.stock || 0), isActive: v.isActive,
    })),
  };
}

function Section({ title, children, description }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <Card className="space-y-4 p-5">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {description && <p className="text-xs text-muted-foreground">{description}</p>}
      </div>
      {children}
    </Card>
  );
}

export default function ProductEditor() {
  const { id } = useParams();
  const isNew = !id || id === 'new';
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const canWrite = hasPermission(me, 'products.write');
  const [form, setForm] = useState<Form>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const opts = useQuery({ queryKey: ['admin', 'catalog-options'], queryFn: () => api<Options>('/admin/catalog-options') });
  const prod = useQuery({
    queryKey: ['admin', 'product', id],
    queryFn: () => api<{ product: unknown }>(`/admin/products/${id}`).then((r) => r.product),
    enabled: !isNew,
  });
  useEffect(() => {
    if (prod.data) setForm(fromApi(prod.data));
  }, [prod.data]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const err = (k: string) => errors[k]?.[0];

  const save = useMutation({
    mutationFn: () =>
      isNew
        ? api<{ id: string }>('/admin/products', { method: 'POST', body: toPayload(form) })
        : api<{ id: string }>(`/admin/products/${id}`, { method: 'PUT', body: toPayload(form) }),
    onSuccess: (r) => {
      toast.success(isNew ? 'Product created' : 'Product saved');
      setErrors({});
      setFormError(null);
      qc.invalidateQueries({ queryKey: ['admin', 'products'] });
      qc.invalidateQueries({ queryKey: ['admin', 'product', r.id] });
      qc.invalidateQueries({ queryKey: ['catalog'] });
      if (isNew) navigate(`/admin/products/${r.id}`, { replace: true });
    },
    onError: (e) => {
      setFormError(e.message);
      setErrors(e instanceof ApiError && e.fields ? e.fields : {});
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
  });
  const del = useMutation({
    mutationFn: () => api(`/admin/products/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Product deleted');
      qc.invalidateQueries({ queryKey: ['admin', 'products'] });
      navigate('/admin/products');
    },
    onError: (e) => {
      setConfirmDelete(false);
      toast.error(e.message);
    },
  });

  if ((!isNew && prod.isPending) || opts.isPending) return <Skeleton className="h-[600px]" />;
  if (prod.isError) return <Alert variant="error">{prod.error.message}</Alert>;
  const o = opts.data!;
  const tops = o.categories.filter((c) => !c.parentId);
  const hasVariants = form.variants.length > 0;
  const disabled = !canWrite;

  const moveImage = (i: number, d: -1 | 1) => {
    const imgs = [...form.images];
    const j = i + d;
    if (j < 0 || j >= imgs.length) return;
    [imgs[i], imgs[j]] = [imgs[j]!, imgs[i]!];
    set('images', imgs);
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
      noValidate
      className="space-y-5 pb-24"
    >
      <PageHeader
        title={isNew ? 'New product' : form.title || 'Edit product'}
        description={<Link to="/admin/products" className="inline-flex items-center gap-1 text-primary hover:underline"><ArrowLeft className="size-3" /> All products</Link>}
        actions={!isNew && form.isPublished ? <Button variant="outline" size="sm" asChild><a href={`/product/${form.slug}`} target="_blank" rel="noreferrer"><ExternalLink /> View in store</a></Button> : undefined}
      />
      {formError && (
        <Alert variant="error" title={formError}>
          {Object.keys(errors).length > 0 && <ul className="list-disc pl-4">{Object.entries(errors).slice(0, 8).map(([k, v]) => <li key={k}><code>{k}</code>: {v[0]}</li>)}</ul>}
        </Alert>
      )}
      {!canWrite && <Alert variant="info">You have read-only access to products.</Alert>}

      <fieldset disabled={disabled} className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          <Section title="Basics">
            <Field id="title" label="Title" error={err('title')}>{(a) => <Input {...a} value={form.title} onChange={(e) => set('title', e.target.value)} />}</Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="sku" label="SKU" error={err('sku')} hint="Unique stock code">{(a) => <Input {...a} value={form.sku} onChange={(e) => set('sku', e.target.value.toUpperCase())} />}</Field>
              <Field id="slug" label="URL slug" error={err('slug')} hint="Leave blank to generate from the title">{(a) => <Input {...a} value={form.slug} onChange={(e) => set('slug', e.target.value)} />}</Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field id="brand" label="Brand" error={err('brandId')}>
                {(a) => <select {...a} className={selectCls} value={form.brandId} onChange={(e) => set('brandId', e.target.value)}><option value="">No brand</option>{o.brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}
              </Field>
              <Field id="type" label="Type">
                {(a) => <select {...a} className={selectCls} value={form.type} onChange={(e) => set('type', e.target.value as Form['type'])}><option value="PHYSICAL">Physical</option><option value="DIGITAL">Digital (software / licence)</option></select>}
              </Field>
              <Field id="condition" label="Condition">
                {(a) => <select {...a} className={selectCls} value={form.condition} onChange={(e) => set('condition', e.target.value as Form['condition'])}>{CONDITIONS.map((c) => <option key={c} value={c}>{CONDITION_LABELS[c]}</option>)}</select>}
              </Field>
            </div>
            <Field id="short" label="Short description" error={err('shortDescription')}>{(a) => <textarea {...a} rows={2} maxLength={500} className={textareaCls} value={form.shortDescription} onChange={(e) => set('shortDescription', e.target.value)} />}</Field>
            <Field id="desc" label="Full description" error={err('description')} hint="Plain text; blank lines start new paragraphs">{(a) => <textarea {...a} rows={8} className={textareaCls} value={form.description} onChange={(e) => set('description', e.target.value)} />}</Field>
          </Section>

          <Section title="Pricing (₦)" description={hasVariants ? 'Variant prices are set per variant below; the store shows the cheapest as the “from” price.' : 'Cost price is private — only staff with product access can see it.'}>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field id="regular" label="Regular price" error={err('regularPrice')}>{(a) => <Input {...a} inputMode="decimal" value={form.regularPrice} onChange={(e) => set('regularPrice', e.target.value)} />}</Field>
              <Field id="sale" label="Sale price (optional)" error={err('salePrice')}>{(a) => <Input {...a} inputMode="decimal" value={form.salePrice} onChange={(e) => set('salePrice', e.target.value)} />}</Field>
              <Field id="cost" label="Cost price (private)" error={err('costPrice')}>{(a) => <Input {...a} inputMode="decimal" value={form.costPrice} onChange={(e) => set('costPrice', e.target.value)} />}</Field>
            </div>
          </Section>

          {!hasVariants && (
            <Section title="Inventory" description="Stock changes are recorded in the inventory history with your name.">
              <div className="grid gap-4 sm:grid-cols-3">
                <Field id="stock" label="Stock on hand" error={err('stock')}>{(a) => <Input {...a} inputMode="numeric" value={form.stock} disabled={form.type === 'DIGITAL' || !form.trackInventory} onChange={(e) => set('stock', e.target.value)} />}</Field>
                <Field id="low" label="Low-stock alert at" error={err('lowStockThreshold')}>{(a) => <Input {...a} inputMode="numeric" value={form.lowStockThreshold} onChange={(e) => set('lowStockThreshold', e.target.value)} />}</Field>
                <div className="pt-7"><Switch checked={form.type === 'DIGITAL' ? false : form.trackInventory} disabled={form.type === 'DIGITAL'} onChange={(v) => set('trackInventory', v)} label="Track stock" /></div>
              </div>
            </Section>
          )}

          <Section title="Variants" description="For options like RAM, storage, processor or colour. Each variant has its own SKU, price and stock. Options format: ram: 16GB, storage: 512GB SSD">
            {err('variants') && <p className="text-sm text-destructive">{err('variants')}</p>}
            {form.variants.map((v, i) => (
              <div key={v.id ?? i} className={cn('grid gap-2 rounded-lg border p-3 sm:grid-cols-6', !v.isActive && 'opacity-60')}>
                <Input aria-label={`Variant ${i + 1} SKU`} placeholder="SKU" value={v.sku} onChange={(e) => set('variants', form.variants.map((x, j) => (j === i ? { ...x, sku: e.target.value.toUpperCase() } : x)))} className="sm:col-span-2" />
                <Input aria-label={`Variant ${i + 1} name`} placeholder="Name (e.g. 16GB / 512GB)" value={v.name} onChange={(e) => set('variants', form.variants.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} className="sm:col-span-4" />
                <Input aria-label={`Variant ${i + 1} options`} placeholder="ram: 16GB, storage: 512GB SSD" value={v.optionsText} onChange={(e) => set('variants', form.variants.map((x, j) => (j === i ? { ...x, optionsText: e.target.value } : x)))} className="sm:col-span-6" />
                {(['regularPrice', 'salePrice', 'costPrice', 'stock'] as const).map((k) => (
                  <Input key={k} aria-label={`Variant ${i + 1} ${k}`} placeholder={{ regularPrice: 'Price', salePrice: 'Sale', costPrice: 'Cost', stock: 'Stock' }[k]} inputMode="decimal" value={v[k]} onChange={(e) => set('variants', form.variants.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))} />
                ))}
                <div className="flex items-center justify-between gap-2 sm:col-span-2">
                  <Switch checked={v.isActive} onChange={(val) => set('variants', form.variants.map((x, j) => (j === i ? { ...x, isActive: val } : x)))} label="Active" />
                  <Button type="button" variant="ghost" size="sm" onClick={() => set('variants', form.variants.filter((_, j) => j !== i))} aria-label={`Remove variant ${i + 1}`}><Trash2 /></Button>
                </div>
                {errors[`variants.${i}.salePrice`] && <p className="text-xs text-destructive sm:col-span-6">{errors[`variants.${i}.salePrice`]![0]}</p>}
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" onClick={() => set('variants', [...form.variants, { sku: '', name: '', optionsText: '', regularPrice: form.regularPrice, salePrice: '', costPrice: '', stock: '0', isActive: true }])}>
              <Plus /> Add variant
            </Button>
          </Section>

          <Section title="Images" description="First image is the main photo. Upload from your computer or phone (large photos are resized automatically), or paste an https:// image link.">
            {form.images.map((img, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                {img.url ? <img src={img.url} alt="" className="size-12 rounded border bg-white object-contain" /> : <span className="size-12 rounded border bg-muted" />}
                <Input aria-label={`Image ${i + 1} URL`} placeholder="https://…" value={img.url} onChange={(e) => set('images', form.images.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} className="min-w-48 flex-1" />
                <Input aria-label={`Image ${i + 1} alt text`} placeholder="Alt text" value={img.alt} onChange={(e) => set('images', form.images.map((x, j) => (j === i ? { ...x, alt: e.target.value } : x)))} className="w-40" />
                <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={img.isScreenshot} onChange={(e) => set('images', form.images.map((x, j) => (j === i ? { ...x, isScreenshot: e.target.checked } : x)))} /> Screenshot</label>
                <Button type="button" variant="ghost" size="icon" onClick={() => moveImage(i, -1)} aria-label="Move up"><ArrowUp /></Button>
                <Button type="button" variant="ghost" size="icon" onClick={() => moveImage(i, 1)} aria-label="Move down"><ArrowDown /></Button>
                <Button type="button" variant="ghost" size="icon" onClick={() => set('images', form.images.filter((_, j) => j !== i))} aria-label={`Remove image ${i + 1}`}><Trash2 /></Button>
              </div>
            ))}
            {Object.keys(errors).filter((k) => k.startsWith('images')).map((k) => <p key={k} className="text-xs text-destructive">{k}: {errors[k]![0]}</p>)}
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => set('images', [...form.images, { url: '', alt: '', isScreenshot: false }])}><Plus /> Add image URL</Button>
              <ImageUploadButton onUploaded={(url) => setForm((f) => ({ ...f, images: [...f.images, { url, alt: f.title, isScreenshot: false }] }))} />
            </div>
          </Section>

          <Section title="Specifications" description="Shown in the Specifications tab and the comparison table.">
            {form.specifications.map((sp, i) => (
              <div key={i} className="grid grid-cols-[1fr_1fr_2fr_auto] gap-2">
                <Input aria-label={`Spec ${i + 1} group`} placeholder="Group" value={sp.group} onChange={(e) => set('specifications', form.specifications.map((x, j) => (j === i ? { ...x, group: e.target.value } : x)))} />
                <Input aria-label={`Spec ${i + 1} label`} placeholder="Label" value={sp.label} onChange={(e) => set('specifications', form.specifications.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                <Input aria-label={`Spec ${i + 1} value`} placeholder="Value" value={sp.value} onChange={(e) => set('specifications', form.specifications.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
                <Button type="button" variant="ghost" size="icon" onClick={() => set('specifications', form.specifications.filter((_, j) => j !== i))} aria-label={`Remove spec ${i + 1}`}><Trash2 /></Button>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" onClick={() => set('specifications', [...form.specifications, { group: 'General', label: '', value: '' }])}><Plus /> Add specification</Button>
          </Section>

          {form.type === 'DIGITAL' && (
            <Section title="Software details" description="Licences are delivered only after verified payment. Licence issuing for SweetTime will connect to its existing licensing system.">
              <Field id="ver" label="Version">{(a) => <Input {...a} value={form.softwareVersion} onChange={(e) => set('softwareVersion', e.target.value)} />}</Field>
              <Field id="req" label="System requirements">{(a) => <textarea {...a} rows={3} className={textareaCls} value={form.systemRequirements} onChange={(e) => set('systemRequirements', e.target.value)} />}</Field>
              <Field id="prov" label="How licences are issued">
                {(a) => (
                  <select {...a} className={selectCls} value={form.licenseProvider} onChange={(e) => set('licenseProvider', e.target.value)}>
                    <option value="">Manual fulfilment by staff</option>
                    {o.licenseProviders.filter((lp) => lp.key !== 'manual').map((lp) => <option key={lp.key} value={lp.key}>{lp.label}{lp.configured ? '' : ' — staff fulfil until connected'}</option>)}
                  </select>
                )}
              </Field>
              <Field id="lic" label="Licence information">{(a) => <textarea {...a} rows={3} className={textareaCls} value={form.licenseInfo} onChange={(e) => set('licenseInfo', e.target.value)} />}</Field>
            </Section>
          )}

          <Section title="Search & sharing (SEO)">
            <Field id="seot" label="SEO title" hint="Defaults to the product title">{(a) => <Input {...a} maxLength={191} value={form.seoTitle} onChange={(e) => set('seoTitle', e.target.value)} />}</Field>
            <Field id="seod" label="SEO description" hint="Defaults to the short description">{(a) => <textarea {...a} rows={2} maxLength={320} className={textareaCls} value={form.seoDescription} onChange={(e) => set('seoDescription', e.target.value)} />}</Field>
          </Section>
        </div>

        <div className="min-w-0 space-y-5">
          <Section title="Visibility">
            <Switch checked={form.isPublished} onChange={(v) => set('isPublished', v)} label="Published (visible in store)" />
            <Switch checked={form.isFeatured} onChange={(v) => set('isFeatured', v)} label="Featured on homepage" />
          </Section>
          <Section title="Categories" description="The first ticked category is the primary one (breadcrumbs).">
            {err('categoryIds') && <p className="text-sm text-destructive">{err('categoryIds')}</p>}
            <div className="max-h-80 space-y-2 overflow-y-auto text-sm">
              {tops.map((t) => (
                <div key={t.id}>
                  {[t, ...o.categories.filter((c) => c.parentId === t.id)].map((c) => (
                    <label key={c.id} className={cn('flex items-center gap-2 py-0.5', c.parentId && 'pl-5', !c.isVisible && 'text-muted-foreground')}>
                      <input
                        type="checkbox"
                        checked={form.categoryIds.includes(c.id)}
                        onChange={(e) => set('categoryIds', e.target.checked ? [...form.categoryIds, c.id] : form.categoryIds.filter((x) => x !== c.id))}
                      />
                      {c.name}{!c.isVisible && ' (hidden)'}{form.categoryIds[0] === c.id && <span className="text-xs text-primary">· primary</span>}
                    </label>
                  ))}
                </div>
              ))}
            </div>
          </Section>
          <Section title="Filter attributes" description="Used by storefront filters (e.g. RAM: 16GB).">
            {o.attributes.map((a) => (
              <Field key={a.key} id={`attr-${a.key}`} label={a.name}>{(ar) => <Input {...ar} value={form.attributes[a.key] ?? ''} onChange={(e) => set('attributes', { ...form.attributes, [a.key]: e.target.value })} />}</Field>
            ))}
          </Section>
          <Section title="More details">
            <Field id="warranty" label="Warranty">{(a) => <Input {...a} value={form.warranty} onChange={(e) => set('warranty', e.target.value)} placeholder="e.g. 1 year manufacturer" />}</Field>
            <Field id="tags" label="Tags" hint="Comma separated; searchable">{(a) => <Input {...a} value={form.tags} onChange={(e) => set('tags', e.target.value)} />}</Field>
            <Field id="video" label="Video URL" error={err('videoUrl')}>{(a) => <Input {...a} value={form.videoUrl} onChange={(e) => set('videoUrl', e.target.value)} />}</Field>
            <div className="grid grid-cols-2 gap-2">
              {(['weightKg', 'lengthCm', 'widthCm', 'heightCm'] as const).map((k) => (
                <Field key={k} id={k} label={{ weightKg: 'Weight (kg)', lengthCm: 'Length (cm)', widthCm: 'Width (cm)', heightCm: 'Height (cm)' }[k]}>
                  {(a) => <Input {...a} inputMode="decimal" value={form[k]} onChange={(e) => set(k, e.target.value)} />}
                </Field>
              ))}
            </div>
          </Section>
          {!isNew && canWrite && (
            <Button type="button" variant="outline" className="w-full text-destructive" onClick={() => setConfirmDelete(true)}><Trash2 /> Delete product</Button>
          )}
        </div>
      </fieldset>

      {canWrite && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 p-3 backdrop-blur md:left-64">
          <div className="mx-auto flex max-w-6xl justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => navigate('/admin/products')}>Cancel</Button>
            <Button type="submit" loading={save.isPending}>{isNew ? 'Create product' : 'Save changes'}</Button>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete this product?"
        body="This permanently removes the product, its variants, images and stock records, and takes it out of every cart and wishlist. Products with orders can’t be deleted — unpublish them instead."
        confirmLabel="Delete permanently"
        destructive
        loading={del.isPending}
        onConfirm={() => del.mutate()}
      />
    </form>
  );
}
