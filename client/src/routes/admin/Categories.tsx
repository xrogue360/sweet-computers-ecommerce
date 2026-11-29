import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowDown, ArrowUp, Eye, EyeOff, Pencil, Plus, Tags, Trash2 } from 'lucide-react';
import { ConfirmDialog, PageHeader, Switch, Table, Td, Th, selectCls, textareaCls } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/input';
import { Alert, Badge, EmptyState, Skeleton } from '@/components/ui/misc';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { ImageField } from '@/components/admin/ImageUpload';

interface Cat {
  id: string; name: string; slug: string; parentId: string | null; description: string | null; imageUrl: string | null;
  isVisible: boolean; sortOrder: number; seoTitle: string | null; seoDescription: string | null; _count: { products: number; children: number };
}
type CatForm = { name: string; slug: string; parentId: string; description: string; imageUrl: string; isVisible: boolean; seoTitle: string; seoDescription: string };

function useInvalidate() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ['admin', 'categories'] });
    qc.invalidateQueries({ queryKey: ['admin', 'catalog-options'] });
    qc.invalidateQueries({ queryKey: ['public', 'categories'] });
  };
}

function CategoryDialog({ cat, all, open, onOpenChange, defaultParent }: { cat: Cat | null; all: Cat[]; open: boolean; onOpenChange: (o: boolean) => void; defaultParent?: string | null }) {
  const invalidate = useInvalidate();
  const [f, setF] = useState<CatForm>(() => ({
    name: cat?.name ?? '', slug: cat?.slug ?? '', parentId: cat?.parentId ?? defaultParent ?? '', description: cat?.description ?? '',
    imageUrl: cat?.imageUrl ?? '', isVisible: cat?.isVisible ?? true, seoTitle: cat?.seoTitle ?? '', seoDescription: cat?.seoDescription ?? '',
  }));
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const m = useMutation({
    mutationFn: () => {
      const body = { ...f, parentId: f.parentId || null, sortOrder: cat?.sortOrder };
      return cat ? api(`/admin/categories/${cat.id}`, { method: 'PUT', body }) : api('/admin/categories', { method: 'POST', body });
    },
    onSuccess: () => {
      toast.success(cat ? 'Category saved' : 'Category created');
      invalidate();
      onOpenChange(false);
    },
    onError: (e) => setErrors(e instanceof ApiError && e.fields ? e.fields : { _: [e.message] }),
  });
  const parents = all.filter((c) => !c.parentId && c.id !== cat?.id);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={cat ? 'Edit category' : 'New category'} className="max-w-lg">
        <h2 className="text-lg font-semibold">{cat ? 'Edit category' : 'New category'}</h2>
        <form className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); setErrors({}); m.mutate(); }} noValidate>
          {errors._ && <Alert variant="error">{errors._[0]}</Alert>}
          <Field id="c-name" label="Name" error={errors.name?.[0]}>{(a) => <Input {...a} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}</Field>
          <Field id="c-slug" label="URL slug" hint="Leave blank to generate" error={errors.slug?.[0]}>{(a) => <Input {...a} value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value })} />}</Field>
          <Field id="c-parent" label="Parent">
            {(a) => <select {...a} className={selectCls} value={f.parentId} onChange={(e) => setF({ ...f, parentId: e.target.value })}><option value="">— Top level —</option>{parents.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
          </Field>
          <Field id="c-desc" label="Description" error={errors.description?.[0]}>{(a) => <textarea {...a} rows={3} className={textareaCls} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />}</Field>
          <Field id="c-img" label="Image" error={errors.imageUrl?.[0]}>{(a) => <ImageField inputProps={a} value={f.imageUrl} onChange={(v) => setF({ ...f, imageUrl: v })} maxSide={1200} />}</Field>
          <Field id="c-seot" label="SEO title">{(a) => <Input {...a} value={f.seoTitle} onChange={(e) => setF({ ...f, seoTitle: e.target.value })} />}</Field>
          <Field id="c-seod" label="SEO description">{(a) => <textarea {...a} rows={2} className={textareaCls} value={f.seoDescription} onChange={(e) => setF({ ...f, seoDescription: e.target.value })} />}</Field>
          <Switch checked={f.isVisible} onChange={(v) => setF({ ...f, isVisible: v })} label="Visible in store" />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={m.isPending}>Save</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function Categories() {
  const invalidate = useInvalidate();
  const q = useQuery({ queryKey: ['admin', 'categories'], queryFn: () => api<{ categories: Cat[] }>('/admin/categories').then((r) => r.categories) });
  const [editing, setEditing] = useState<{ cat: Cat | null; parent?: string | null } | null>(null);
  const [deleting, setDeleting] = useState<Cat | null>(null);
  const reorder = useMutation({
    mutationFn: (items: { id: string; sortOrder: number }[]) => api('/admin/categories/reorder', { method: 'POST', body: { items } }),
    onSuccess: invalidate,
    onError: (e) => toast.error(e.message),
  });
  const toggle = useMutation({
    mutationFn: (c: Cat) => api(`/admin/categories/${c.id}`, { method: 'PUT', body: { ...c, isVisible: !c.isVisible } }),
    onSuccess: invalidate,
    onError: (e) => toast.error(e.message),
  });
  const del = useMutation({
    mutationFn: (c: Cat) => api(`/admin/categories/${c.id}`, { method: 'DELETE' }),
    onSuccess: () => { toast.success('Category deleted'); invalidate(); setDeleting(null); },
    onError: (e) => { toast.error(e.message); setDeleting(null); },
  });

  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.isError) return <Alert variant="error">{q.error.message}</Alert>;
  const all = q.data;
  const siblings = (parentId: string | null) => all.filter((c) => c.parentId === parentId).sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  const move = (c: Cat, d: -1 | 1) => {
    const sib = siblings(c.parentId);
    const i = sib.findIndex((x) => x.id === c.id);
    const j = i + d;
    if (j < 0 || j >= sib.length) return;
    [sib[i], sib[j]] = [sib[j]!, sib[i]!];
    reorder.mutate(sib.map((x, k) => ({ id: x.id, sortOrder: k })));
  };

  const row = (c: Cat, depth: number) => (
    <tr key={c.id} className={cn(!c.isVisible && 'text-muted-foreground')}>
      <Td><span style={{ paddingLeft: depth * 20 }} className="font-medium">{depth ? '└ ' : ''}{c.name}</span>{!c.isVisible && <Badge variant="muted" className="ml-2">Hidden</Badge>}</Td>
      <Td className="font-mono text-xs">{c.slug}</Td>
      <Td className="text-right tabular-nums">{c._count.products}</Td>
      <Td className="text-right">
        <div className="flex justify-end gap-0.5">
          <Button variant="ghost" size="icon" onClick={() => move(c, -1)} aria-label={`Move ${c.name} up`}><ArrowUp /></Button>
          <Button variant="ghost" size="icon" onClick={() => move(c, 1)} aria-label={`Move ${c.name} down`}><ArrowDown /></Button>
          <Button variant="ghost" size="icon" onClick={() => toggle.mutate(c)} aria-label={c.isVisible ? `Hide ${c.name}` : `Show ${c.name}`}>{c.isVisible ? <Eye /> : <EyeOff />}</Button>
          {!c.parentId && <Button variant="ghost" size="icon" onClick={() => setEditing({ cat: null, parent: c.id })} aria-label={`Add subcategory to ${c.name}`}><Plus /></Button>}
          <Button variant="ghost" size="icon" onClick={() => setEditing({ cat: c })} aria-label={`Edit ${c.name}`}><Pencil /></Button>
          <Button variant="ghost" size="icon" onClick={() => setDeleting(c)} aria-label={`Delete ${c.name}`}><Trash2 /></Button>
        </div>
      </Td>
    </tr>
  );

  return (
    <div>
      <PageHeader title="Categories" description="Reorder, hide, edit and nest categories. Hidden categories and their products disappear from the store." actions={<Button size="sm" onClick={() => setEditing({ cat: null })}><Plus /> Add category</Button>} />
      {all.length === 0 ? <EmptyState icon={Tags} title="No categories yet" /> : (
        <Table caption="Categories" minWidth={640}>
          <thead><tr><Th>Name</Th><Th>Slug</Th><Th className="text-right">Products</Th><Th className="text-right">Actions</Th></tr></thead>
          <tbody>{siblings(null).flatMap((t) => [row(t, 0), ...siblings(t.id).map((c) => row(c, 1))])}</tbody>
        </Table>
      )}
      {editing && <CategoryDialog key={editing.cat?.id ?? `new-${editing.parent}`} cat={editing.cat} all={all} defaultParent={editing.parent} open onOpenChange={(o) => !o && setEditing(null)} />}
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete “${deleting?.name}”?`}
        body="Only empty categories (no products or subcategories) can be deleted. To take a category out of the store without deleting it, hide it instead."
        confirmLabel="Delete"
        destructive
        loading={del.isPending}
        onConfirm={() => deleting && del.mutate(deleting)}
      />
    </div>
  );
}

interface Brand { id: string; name: string; slug: string; logoUrl: string | null; isVisible: boolean; _count: { products: number } }

export function Brands() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'brands'], queryFn: () => api<{ brands: Brand[] }>('/admin/brands').then((r) => r.brands) });
  const [f, setF] = useState<{ id?: string; name: string; logoUrl: string; isVisible: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const done = () => { qc.invalidateQueries({ queryKey: ['admin', 'brands'] }); qc.invalidateQueries({ queryKey: ['admin', 'catalog-options'] }); };
  const save = useMutation({
    mutationFn: () => (f?.id ? api(`/admin/brands/${f.id}`, { method: 'PUT', body: f }) : api('/admin/brands', { method: 'POST', body: f })),
    onSuccess: () => { toast.success('Brand saved'); done(); setF(null); },
    onError: (e) => setError(e.message),
  });
  const del = useMutation({
    mutationFn: (id: string) => api(`/admin/brands/${id}`, { method: 'DELETE' }),
    onSuccess: () => { toast.success('Brand deleted'); done(); },
    onError: (e) => toast.error(e.message),
  });
  return (
    <div>
      <PageHeader title="Brands" actions={<Button size="sm" onClick={() => { setError(null); setF({ name: '', logoUrl: '', isVisible: true }); }}><Plus /> Add brand</Button>} />
      {q.isPending ? <Skeleton className="h-64" /> : q.isError ? <Alert variant="error">{q.error.message}</Alert> : (
        <Table caption="Brands" minWidth={520}>
          <thead><tr><Th className="w-24">Logo</Th><Th>Name</Th><Th className="text-right">Products</Th><Th>Status</Th><Th className="text-right">Actions</Th></tr></thead>
          <tbody>
            {q.data.map((b) => (
              <tr key={b.id}>
                <Td>
                  {/* White tile so dark logos (Apple, ASUS, Sony) stay visible in dark mode. */}
                  <span className="flex h-10 w-20 items-center justify-center rounded border bg-white p-1">
                    {b.logoUrl ? <img src={b.logoUrl} alt={`${b.name} logo`} className="max-h-full max-w-full object-contain" loading="lazy" /> : <span className="text-[10px] text-slate-400">No logo</span>}
                  </span>
                </Td>
                <Td className="font-medium">{b.name}</Td>
                <Td className="text-right tabular-nums">{b._count.products}</Td>
                <Td><Badge variant={b.isVisible ? 'success' : 'muted'}>{b.isVisible ? 'Visible' : 'Hidden'}</Badge></Td>
                <Td className="text-right">
                  <Button variant="ghost" size="icon" onClick={() => { setError(null); setF({ id: b.id, name: b.name, logoUrl: b.logoUrl ?? '', isVisible: b.isVisible }); }} aria-label={`Edit ${b.name}`}><Pencil /></Button>
                  <Button variant="ghost" size="icon" onClick={() => del.mutate(b.id)} aria-label={`Delete ${b.name}`}><Trash2 /></Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <Dialog open={Boolean(f)} onOpenChange={(o) => !o && setF(null)}>
        <DialogContent title="Brand" className="max-w-md">
          {f && (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
              <h2 className="text-lg font-semibold">{f.id ? 'Edit brand' : 'New brand'}</h2>
              {error && <Alert variant="error">{error}</Alert>}
              <Field id="b-name" label="Name">{(a) => <Input {...a} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}</Field>
              <Field id="b-logo" label="Logo (optional)">{(a) => <ImageField inputProps={a} value={f.logoUrl} onChange={(v) => setF({ ...f, logoUrl: v })} maxSide={600} />}</Field>
              <Switch checked={f.isVisible} onChange={(v) => setF({ ...f, isVisible: v })} label="Visible" />
              <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setF(null)}>Cancel</Button><Button type="submit" loading={save.isPending}>Save</Button></div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
