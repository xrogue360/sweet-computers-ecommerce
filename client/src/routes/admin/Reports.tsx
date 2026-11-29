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
import { cn, formatNaira } from '@/lib/utils';
import { DailyBars, HBars, fillDays } from '@/components/admin/charts';
import { Card } from '@/components/ui/misc';

type ReportData = { columns: string[]; rows: (string | number | null)[][]; note?: string };
const num = (v: string | number | null | undefined) => Number(v ?? 0) || 0;

/** The chart that fits each report (none for stock valuation and reviews, where the table is the point). */
function ReportChart({ type, data, from, to }: { type: string; data: ReportData; from: string; to: string }) {
  const r = data.rows;
  if (!r.length) return null;
  const daily = (col: number, label: string, format: (n: number) => string) => (
    <DailyBars label={label} format={format} data={fillDays(from, to, r.map((x) => ({ date: String(x[0]), value: num(x[col]) })), (date) => ({ date, value: 0 }))} />
  );
  let title = '';
  let chart: React.ReactNode = null;
  if (type === 'sales') { title = 'Paid sales by day (total)'; chart = daily(5, 'Total sales', (n) => formatNaira(n)); }
  else if (type === 'customers') { title = 'New customer accounts by day'; chart = daily(1, 'New accounts', (n) => String(Math.round(n))); }
  else if (type === 'products') {
    title = 'Top 10 products by units sold';
    chart = <HBars label={title} valueHead="Units" format={String} rows={r.slice(0, 10).map((x) => ({ key: String(x[0]), label: String(x[1]), value: num(x[2]), detail: `Revenue ${formatNaira(num(x[3]))}` }))} />;
  } else if (type === 'coupons') {
    const used = r.filter((x) => num(x[1]) > 0).slice(0, 10);
    if (!used.length) return null;
    title = 'Coupon uses';
    chart = <HBars label={title} valueHead="Uses" format={String} rows={used.map((x) => ({ key: String(x[0]), label: String(x[0]), value: num(x[1]), detail: `Discount given ${formatNaira(num(x[2]))}` }))} />;
  }
  if (!chart) return null;
  return (
    <Card className="mb-4 p-5">
      <h2 className="mb-3 font-semibold">{title}</h2>
      {chart}
    </Card>
  );
}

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
    queryFn: () => api<ReportData>(`/admin/reports/${type}?from=${from}&to=${to}`),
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
            <EmptyState icon={BarChart3} title="No data for this range">{type === 'sales' || type === 'products' ? 'Sales reports fill in as orders are paid.' : undefined}</EmptyState>
          ) : (
            <>
            <ReportChart type={type} data={q.data} from={from} to={to} />
            <Table caption={type} minWidth={640}>
              <thead><tr>{q.data.columns.map((c) => <Th key={c} className={numeric(c) ? 'text-right' : undefined}>{c}</Th>)}</tr></thead>
              <tbody>
                {q.data.rows.map((r, i) => (
                  <tr key={i}>{r.map((v, j) => <Td key={j} className={numeric(q.data.columns[j] ?? '') ? 'text-right tabular-nums' : undefined}>{v === null || v === '' ? '—' : String(v)}</Td>)}</tr>
                ))}
              </tbody>
            </Table>
            </>
          )}
        </>
      )}
    </div>
  );
}
