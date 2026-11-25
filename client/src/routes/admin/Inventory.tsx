import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { History, Warehouse } from 'lucide-react';
import { Pager, PageHeader, SearchInput, Table, Td, Th, selectCls } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/input';
import { Alert, EmptyState, Skeleton } from '@/components/ui/misc';
import { hasPermission, useMe } from '@/hooks/useAuth';
import { cn } from '@/lib/utils';
import { api, ApiError } from '@/lib/api';

interface Item {
  id: string; sku: string; title: string; variantName: string | null; productId: string; onHand: number; reserved: number;
  available: number; lowStockThreshold: number; trackInventory: boolean; version: number;
}
interface Txn {
  id: string; type: string; quantityChange: number; onHandAfter: number; reservedAfter: number; reason: string | null; createdAt: string;
  actor: { email: string; firstName: string; lastName: string } | null; order: { orderNumber: string } | null;
}

function AdjustDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<'delta' | 'set'>('delta');
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState('');
  const [threshold, setThreshold] = useState(String(item.lowStockThreshold));
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const n = Number(quantity || 0);
  const preview = mode === 'set' ? n : item.onHand + n;
  const m = useMutation({
    mutationFn: () =>
      api(`/admin/inventory/${item.id}/adjust`, {
        method: 'POST',
        body: { mode, quantity: n, reason, lowStockThreshold: Number(threshold), expectedVersion: item.version },
      }),
    onSuccess: () => {
      toast.success('Stock updated');
      qc.invalidateQueries({ queryKey: ['admin', 'inventory'] });
      qc.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
      onClose();
    },
    onError: (e) => setErrors(e instanceof ApiError && e.fields ? e.fields : { _: [e.message] }),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Adjust stock for ${item.sku}`} className="max-w-md">
        <h2 className="text-lg font-semibold">Adjust stock</h2>
        <p className="text-sm text-muted-foreground">{item.title}{item.variantName ? ` — ${item.variantName}` : ''} · {item.sku}</p>
        <p className="mt-1 text-sm">On hand <strong>{item.onHand}</strong> · reserved <strong>{item.reserved}</strong> · available <strong>{item.available}</strong></p>
        <form className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); setErrors({}); m.mutate(); }} noValidate>
          {errors._ && <Alert variant="error">{errors._[0]}</Alert>}
          <fieldset className="flex gap-4 text-sm">
            <legend className="sr-only">Adjustment type</legend>
            <label className="flex items-center gap-2"><input type="radio" checked={mode === 'delta'} onChange={() => setMode('delta')} /> Add / remove</label>
            <label className="flex items-center gap-2"><input type="radio" checked={mode === 'set'} onChange={() => setMode('set')} /> Set exact count</label>
          </fieldset>
          <Field id="adj-q" label={mode === 'delta' ? 'Change (use − to remove)' : 'New on-hand count'} error={errors.quantity?.[0]} hint={`On hand after: ${Number.isFinite(preview) ? preview : '—'}`}>
            {(a) => <Input {...a} inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder={mode === 'delta' ? 'e.g. 10 or -2' : 'e.g. 25'} />}
          </Field>
          <Field id="adj-r" label="Reason" error={errors.reason?.[0]} hint="Recorded in the audit history">
            {(a) => <Input {...a} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. New delivery from supplier" />}
          </Field>
          <Field id="adj-t" label="Low-stock alert at" error={errors.lowStockThreshold?.[0]}>{(a) => <Input {...a} inputMode="numeric" value={threshold} onChange={(e) => setThreshold(e.target.value)} />}</Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={m.isPending}>Save adjustment</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function HistoryDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const q = useQuery({ queryKey: ['admin', 'inventory', 'history', item.id], queryFn: () => api<{ history: Txn[] }>(`/admin/inventory/${item.id}/history`).then((r) => r.history) });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Stock history for ${item.sku}`}>
        <h2 className="text-lg font-semibold">Stock history · {item.sku}</h2>
        <div className="mt-3 max-h-[60vh] overflow-y-auto">
          {q.isPending ? <Skeleton className="h-40" /> : q.data?.length ? (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1">When</th><th>Type</th><th className="text-right">Change</th><th className="text-right">On hand</th><th>By / reason</th></tr></thead>
              <tbody>
                {q.data.map((t) => (
                  <tr key={t.id} className="border-t">
                    <td className="py-1.5 pr-2 whitespace-nowrap">{new Date(t.createdAt).toLocaleString('en-NG')}</td>
                    <td className="pr-2 text-xs">{t.type}</td>
                    <td className={`pr-2 text-right font-semibold tabular-nums ${t.quantityChange > 0 ? 'text-success' : 'text-destructive'}`}>{t.quantityChange > 0 ? '+' : ''}{t.quantityChange}</td>
                    <td className="pr-2 text-right tabular-nums">{t.onHandAfter}</td>
                    <td className="text-xs">{t.actor ? `${t.actor.firstName} ${t.actor.lastName}` : t.order ? `Order ${t.order.orderNumber}` : 'System'}{t.reason ? ` — ${t.reason}` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="py-6 text-center text-sm text-muted-foreground">No stock movements recorded yet.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function Inventory() {
  const { data: me } = useMe();
  const canWrite = hasPermission(me, 'inventory.write');
  const [params, setParams] = useSearchParams();
  const [adjusting, setAdjusting] = useState<Item | null>(null);
  const [history, setHistory] = useState<Item | null>(null);
  const qs = new URLSearchParams(params);
  const q = useQuery({
    queryKey: ['admin', 'inventory', qs.toString()],
    queryFn: () => api<{ items: Item[]; total: number; page: number; pageCount: number }>(`/admin/inventory?${qs}`),
    placeholderData: keepPreviousData,
  });
  const set = (k: string, v: string | null) => {
    const n = new URLSearchParams(params);
    if (v) n.set(k, v);
    else n.delete(k);
    if (k !== 'page') n.delete('page');
    setParams(n);
  };
  return (
    <div>
      <PageHeader title="Inventory" description="Every stock change is recorded with who made it and why. Reserved units belong to unpaid orders." />
      <div className="mb-4 flex flex-wrap gap-2">
        <SearchInput value={params.get('q') ?? ''} onChange={(v) => set('q', v)} placeholder="Search SKU or product" />
        <select aria-label="Stock filter" className={cn(selectCls, 'h-10 w-auto')} value={params.get('filter') ?? 'all'} onChange={(e) => set('filter', e.target.value === 'all' ? null : e.target.value)}>
          <option value="all">All items</option><option value="low">Low stock</option><option value="out">Out of stock</option>
        </select>
      </div>
      {q.isPending ? <Skeleton className="h-96" /> : q.isError ? <Alert variant="error">{q.error.message}</Alert> : q.data.items.length === 0 ? (
        <EmptyState icon={Warehouse} title="No matching stock items" />
      ) : (
        <>
          <Table caption="Inventory" minWidth={760}>
            <thead><tr><Th>SKU</Th><Th>Item</Th><Th className="text-right">On hand</Th><Th className="text-right">Reserved</Th><Th className="text-right">Available</Th><Th className="text-right">Alert at</Th><Th className="text-right">Actions</Th></tr></thead>
            <tbody>
              {q.data.items.map((i) => (
                <tr key={i.id}>
                  <Td className="font-mono text-xs">{i.sku}</Td>
                  <Td><Link to={`/admin/products/${i.productId}`} className="hover:text-primary">{i.title}</Link>{i.variantName && <span className="block text-xs text-muted-foreground">{i.variantName}</span>}</Td>
                  <Td className="text-right tabular-nums">{i.trackInventory ? i.onHand : '—'}</Td>
                  <Td className="text-right tabular-nums">{i.reserved}</Td>
                  <Td className={`text-right font-semibold tabular-nums ${!i.trackInventory ? '' : i.available <= 0 ? 'text-destructive' : i.available <= i.lowStockThreshold ? 'text-amber-600' : ''}`}>{i.trackInventory ? i.available : 'Untracked'}</Td>
                  <Td className="text-right tabular-nums">{i.lowStockThreshold}</Td>
                  <Td className="text-right">
                    <Button variant="ghost" size="sm" onClick={() => setHistory(i)} aria-label={`History for ${i.sku}`}><History /></Button>
                    {canWrite && i.trackInventory && <Button variant="outline" size="sm" onClick={() => setAdjusting(i)}>Adjust</Button>}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Pager page={q.data.page} pageCount={q.data.pageCount} total={q.data.total} onPage={(p) => set('page', String(p))} />
        </>
      )}
      {adjusting && <AdjustDialog item={adjusting} onClose={() => setAdjusting(null)} />}
      {history && <HistoryDialog item={history} onClose={() => setHistory(null)} />}
    </div>
  );
}
