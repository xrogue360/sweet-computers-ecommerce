import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { BarChart3, Download } from 'lucide-react';
import { PageHeader, Table, Td, Th } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Alert, EmptyState, Skeleton } from '@/components/ui/misc';
import { hasPermission, useMe } from '@/hooks/useAuth';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

const REPORTS = [
  { key: 'sales', label: 'Sales by day', needs: null },
  { key: 'products', label: 'Product performance', needs: 'products.read' },
  { key: 'inventory', label: 'Stock valuation', needs: 'products.read' },
  { key: 'customers', label: 'New customers', needs: null },
  { key: 'coupons', label: 'Coupon usage', needs: null },
  { key: 'reviews', label: 'Reviews', needs: null },
] as const;

const iso = (d: Date) => d.toISOString().slice(0, 10);

export default function Reports() {
  const { data: me } = useMe();
  const available = REPORTS.filter((r) => !r.needs || hasPermission(me, r.needs));
  const [type, setType] = useState<string>(available[0]?.key ?? 'sales');
  const [to, setTo] = useState(iso(new Date()));
  const [from, setFrom] = useState(iso(new Date(Date.now() - 29 * 86_400_000)));
  const q = useQuery({
    queryKey: ['admin', 'report', type, from, to],
    queryFn: () => api<{ columns: string[]; rows: (string | number | null)[][]; note?: string }>(`/admin/reports/${type}?from=${from}&to=${to}`),
    placeholderData: keepPreviousData,
  });
  const download = async () => {
    const res = await fetch(`/api/admin/reports/${type}?from=${from}&to=${to}&format=csv`, { credentials: 'same-origin' });
    if (!res.ok) return toast.error('Export failed');
    const url = URL.createObjectURL(await res.blob());
    Object.assign(document.createElement('a'), { href: url, download: `${type}-report-${from}-to-${to}.csv` }).click();
    URL.revokeObjectURL(url);
  };
  const numeric = (c: string) => /\(₦|Orders|Units|Uses|On hand|Reserved|Approved|Pending|Rejected|accounts|rating/i.test(c);
  return (
    <div>
      <PageHeader
        title="Reports"
        description="Live figures from the database. Download any report as CSV for Excel or Google Sheets."
        actions={
          <div className="flex flex-wrap items-end gap-2 text-sm">
            <label className="space-y-1"><span className="block text-xs text-muted-foreground">From</span><Input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} className="h-9" /></label>
            <label className="space-y-1"><span className="block text-xs text-muted-foreground">To</span><Input type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} className="h-9" /></label>
            <Button size="sm" variant="outline" onClick={download}><Download /> CSV</Button>
          </div>
        }
      />
      <div role="tablist" className="mb-4 flex gap-1 overflow-x-auto border-b">
        {available.map((r) => (
          <button key={r.key} role="tab" type="button" aria-selected={type === r.key} onClick={() => setType(r.key)} className={cn('-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-semibold', type === r.key ? 'border-primary text-primary' : 'border-transparent text-muted-foreground')}>
            {r.label}
          </button>
        ))}
      </div>
      {q.isPending ? <Skeleton className="h-60" /> : q.isError ? <Alert variant="error">{q.error.message}</Alert> : (
        <>
          {q.data.note && <p className="mb-2 text-xs text-muted-foreground">{q.data.note}</p>}
          {q.data.rows.length === 0 ? (
            <EmptyState icon={BarChart3} title="No data for this range">{type === 'sales' || type === 'products' ? 'Sales reports fill in once orders and payments are live (Phase 4).' : undefined}</EmptyState>
          ) : (
            <Table caption={type} minWidth={640}>
              <thead><tr>{q.data.columns.map((c) => <Th key={c} className={numeric(c) ? 'text-right' : undefined}>{c}</Th>)}</tr></thead>
              <tbody>
                {q.data.rows.map((r, i) => (
                  <tr key={i}>{r.map((v, j) => <Td key={j} className={numeric(q.data.columns[j] ?? '') ? 'text-right tabular-nums' : undefined}>{v === null || v === '' ? '—' : String(v)}</Td>)}</tr>
                ))}
              </tbody>
            </Table>
          )}
        </>
      )}
    </div>
  );
}
