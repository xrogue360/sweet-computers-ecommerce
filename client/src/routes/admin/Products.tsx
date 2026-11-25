import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download, Package, Plus, Upload } from 'lucide-react';
import { Pager, PageHeader, SearchInput, Table, Td, Th, selectCls, textareaCls } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Alert, Badge, EmptyState, Skeleton } from '@/components/ui/misc';
import { hasPermission, useMe } from '@/hooks/useAuth';
import { cn } from '@/lib/utils';
import { api, ApiError } from '@/lib/api';
import { formatNaira } from '@/lib/utils';

interface Row {
  id: string; sku: string; title: string; slug: string; isPublished: boolean; isFeatured: boolean; type: string; price: string;
  costPrice: string | null; hasVariants: boolean; variantCount: number; brand: string | null; image: string | null;
  stock: { available: number | null; low: boolean; out: boolean };
}

interface ImportResult {
  committed: boolean;
  results: { row: number; sku: string; action: 'create' | 'update' | 'error'; errors?: string[] }[];
  summary: { create: number; update: number; error: number };
}

function ImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
  const m = useMutation({ mutationFn: (dryRun: boolean) => api<ImportResult>('/admin/products/import', { method: 'POST', body: { csv, dryRun } }) });
  const result = m.data;
  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) { m.reset(); setCsv(''); setFileName(''); } }}>
      <DialogContent title="Import products from CSV">
        <h2 className="text-lg font-semibold">Import products (CSV)</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Creates or updates <strong>simple products</strong> by SKU. Required columns: <code>sku</code>, <code>title</code>, <code>regular_price</code>.
          Optional: brand, category_slugs (separated by |), sale_price, cost_price, stock, low_stock_threshold, condition, type, warranty, short_description,
          description, image_urls (|), tags (|), published, featured. Tip: export first to get a template.
        </p>
        <div className="mt-4 space-y-3">
          <label className="block">
            <span className="text-sm font-medium">CSV file</span>
            <input
              type="file"
              accept=".csv,text/csv"
              className="mt-1 block w-full text-sm"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                if (f.size > 3_000_000) return toast.error('File is larger than 3 MB. Split it into smaller files.');
                setFileName(f.name);
                setCsv(await f.text());
                m.reset();
              }}
            />
          </label>
          {fileName && <p className="text-xs text-muted-foreground">{fileName} · {csv.split(/\r?\n/).filter(Boolean).length - 1} rows</p>}
          {!fileName && <textarea aria-label="Or paste CSV" placeholder="…or paste CSV here" value={csv} onChange={(e) => { setCsv(e.target.value); m.reset(); }} rows={5} className={textareaCls} />}
          {m.isError && <Alert variant="error">{m.error.message}</Alert>}
          {result && (
            <div className="space-y-2">
              <Alert variant={result.summary.error ? 'error' : result.committed ? 'success' : 'info'} title={result.committed ? 'Import complete' : result.summary.error ? 'Fix these rows, then validate again' : 'Validation passed'}>
                {result.summary.create} to create · {result.summary.update} to update · {result.summary.error} with errors
                {result.summary.error > 0 && ' — nothing was imported.'}
              </Alert>
              {result.results.some((r) => r.action === 'error') && (
                <ul className="max-h-48 space-y-1 overflow-y-auto rounded border p-2 text-xs">
                  {result.results.filter((r) => r.action === 'error').map((r) => (
                    <li key={r.row}><strong>Row {r.row}{r.sku ? ` (${r.sku})` : ''}:</strong> {r.errors?.join('; ')}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={!csv.trim()} loading={m.isPending && m.variables === true} onClick={() => m.mutate(true)}>Validate</Button>
            <Button
              disabled={!result || result.committed || result.summary.error > 0}
              loading={m.isPending && m.variables === false}
              onClick={() =>
                m.mutate(false, {
                  onSuccess: (r) => {
                    if (r.committed) {
                      toast.success(`Imported: ${r.summary.create} created, ${r.summary.update} updated`);
                      qc.invalidateQueries({ queryKey: ['admin', 'products'] });
                    }
                  },
                })
              }
            >
              Import {result && !result.summary.error ? `${result.summary.create + result.summary.update} rows` : ''}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function Products() {
  const { data: me } = useMe();
  const canWrite = hasPermission(me, 'products.write');
  const [params, setParams] = useSearchParams();
  const [importing, setImporting] = useState(false);
  const qs = new URLSearchParams(params);
  qs.set('pageSize', '25');
  const q = useQuery({
    queryKey: ['admin', 'products', qs.toString()],
    queryFn: () => api<{ products: Row[]; total: number; page: number; pageCount: number }>(`/admin/products?${qs}`),
    placeholderData: keepPreviousData,
  });
  const set = (k: string, v: string | null) => {
    const n = new URLSearchParams(params);
    if (v) n.set(k, v);
    else n.delete(k);
    if (k !== 'page') n.delete('page');
    setParams(n);
  };
  const qc = useQueryClient();
  const publish = useMutation({
    mutationFn: ({ id, isPublished }: { id: string; isPublished: boolean }) => api(`/admin/products/${id}/publish`, { method: 'PATCH', body: { isPublished } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'products'] }),
    onError: (e) => toast.error(e.message),
  });

  const download = async () => {
    const res = await fetch('/api/admin/products/export.csv', { credentials: 'same-origin' });
    if (!res.ok) return toast.error(new ApiError(res.status, 'EXPORT', 'Export failed').message);
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = `products-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <PageHeader
        title="Products"
        actions={
          <>
            <Button variant="outline" size="sm" onClick={download}><Download /> Export CSV</Button>
            {canWrite && <Button variant="outline" size="sm" onClick={() => setImporting(true)}><Upload /> Import CSV</Button>}
            {canWrite && <Button size="sm" asChild><Link to="/admin/products/new"><Plus /> Add product</Link></Button>}
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchInput value={params.get('q') ?? ''} onChange={(v) => set('q', v)} placeholder="Search title or SKU" />
        <select aria-label="Status" value={params.get('status') ?? 'all'} onChange={(e) => set('status', e.target.value === 'all' ? null : e.target.value)} className={cn(selectCls, 'h-10 w-auto')}>
          <option value="all">All statuses</option><option value="published">Published</option><option value="draft">Draft</option>
        </select>
        <select aria-label="Stock" value={params.get('stock') ?? 'all'} onChange={(e) => set('stock', e.target.value === 'all' ? null : e.target.value)} className={cn(selectCls, 'h-10 w-auto')}>
          <option value="all">All stock</option><option value="low">Low stock</option><option value="out">Out of stock</option>
        </select>
      </div>
      {q.isPending ? (
        <Skeleton className="h-96" />
      ) : q.isError ? (
        <Alert variant="error">{q.error.message}</Alert>
      ) : q.data.products.length === 0 ? (
        <EmptyState icon={Package} title="No products found">{canWrite ? 'Add your first product or import a CSV.' : 'Try a different filter.'}</EmptyState>
      ) : (
        <>
          <Table caption="Products" minWidth={820}>
            <thead><tr><Th>Product</Th><Th>SKU</Th><Th className="text-right">Price</Th><Th className="text-right">Cost</Th><Th className="text-right">Stock</Th><Th>Status</Th><Th /></tr></thead>
            <tbody>
              {q.data.products.map((p) => (
                <tr key={p.id} className="hover:bg-muted/30">
                  <Td>
                    <div className="flex items-center gap-3">
                      {p.image ? <img src={p.image} alt="" className="size-10 rounded border bg-white object-contain" /> : <span className="grid size-10 place-items-center rounded border bg-secondary"><Package className="size-4 text-primary/50" /></span>}
                      <div className="min-w-0">
                        <Link to={`/admin/products/${p.id}`} className="line-clamp-1 font-medium hover:text-primary">{p.title}</Link>
                        <p className="text-xs text-muted-foreground">{p.brand ?? 'No brand'}{p.hasVariants ? ` · ${p.variantCount} variants` : ''}{p.type === 'DIGITAL' ? ' · Digital' : ''}</p>
                      </div>
                    </div>
                  </Td>
                  <Td className="font-mono text-xs">{p.sku}</Td>
                  <Td className="text-right tabular-nums">{p.hasVariants && 'from '}{formatNaira(p.price)}</Td>
                  <Td className="text-right tabular-nums text-muted-foreground">{p.costPrice ? formatNaira(p.costPrice) : '—'}</Td>
                  <Td className={`text-right tabular-nums ${p.stock.out ? 'font-semibold text-destructive' : p.stock.low ? 'font-semibold text-amber-600' : ''}`}>
                    {p.stock.available === null ? '∞' : p.stock.available}
                  </Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      <Badge variant={p.isPublished ? 'success' : 'muted'}>{p.isPublished ? 'Published' : 'Draft'}</Badge>
                      {p.isFeatured && <Badge>Featured</Badge>}
                    </div>
                  </Td>
                  <Td className="text-right">
                    {canWrite && (
                      <Button variant="ghost" size="sm" onClick={() => publish.mutate({ id: p.id, isPublished: !p.isPublished })} aria-label={`${p.isPublished ? 'Unpublish' : 'Publish'} ${p.title}`}>
                        {p.isPublished ? 'Unpublish' : 'Publish'}
                      </Button>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Pager page={q.data.page} pageCount={q.data.pageCount} total={q.data.total} onPage={(p) => set('page', String(p))} />
        </>
      )}
      <ImportDialog open={importing} onOpenChange={setImporting} />
    </div>
  );
}
