import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import type { DashboardDTO } from '@shared/admin';
import { PageHeader, StatTile, Table, Td, Th } from '@/components/admin/kit';
import { Alert, Card, EmptyState, Skeleton } from '@/components/ui/misc';
import { Input } from '@/components/ui/input';
import { hasPermission, useMe } from '@/hooks/useAuth';
import { api } from '@/lib/api';
import { formatNaira } from '@/lib/utils';

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Every day in range (so days without sales show as zero, not gaps). */
function fillDays(from: string, to: string, rows: DashboardDTO['salesByDay']) {
  const out: { date: string; revenue: number; orders: number }[] = [];
  const byDate = new Map(rows.map((r) => [r.date, r]));
  for (let d = new Date(`${from.slice(0, 10)}T00:00:00Z`); iso(d) <= to.slice(0, 10); d = new Date(d.getTime() + 86_400_000)) {
    const r = byDate.get(iso(d));
    out.push({ date: iso(d), revenue: r ? Number(r.revenue) : 0, orders: r?.orders ?? 0 });
  }
  return out;
}

/** Single-series daily revenue bars: one brand hue, 4px rounded tops, hover tooltip, table view. */
function RevenueChart({ data }: { data: ReturnType<typeof fillDays> }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(...data.map((d) => d.revenue), 1);
  const W = 720;
  const H = 220;
  const pad = { top: 12, right: 8, bottom: 22, left: 8 };
  const innerH = H - pad.top - pad.bottom;
  const slot = (W - pad.left - pad.right) / data.length;
  const barW = Math.max(2, slot - 2); // 2px surface gap between bars
  const ticks = [0.5, 1].map((f) => f * max);
  const h = hover !== null ? data[hover] : null;

  return (
    <div>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-56 w-full" role="img" aria-label={`Daily revenue, ${data[0]?.date} to ${data.at(-1)?.date}. Peak ${formatNaira(max)}.`}>
          {ticks.map((t) => {
            const y = pad.top + innerH - (t / max) * innerH;
            return <line key={t} x1={pad.left} x2={W - pad.right} y1={y} y2={y} stroke="var(--border)" strokeDasharray="3 3" />;
          })}
          <line x1={pad.left} x2={W - pad.right} y1={pad.top + innerH} y2={pad.top + innerH} stroke="var(--border)" />
          {data.map((d, i) => {
            const bh = d.revenue > 0 ? Math.max(2, (d.revenue / max) * innerH) : 0;
            const x = pad.left + i * slot + (slot - barW) / 2;
            const y = pad.top + innerH - bh;
            const r = Math.min(4, barW / 2, bh);
            return (
              <g key={d.date}>
                {bh > 0 && (
                  <path
                    d={`M${x},${pad.top + innerH} V${y + r} Q${x},${y} ${x + r},${y} H${x + barW - r} Q${x + barW},${y} ${x + barW},${y + r} V${pad.top + innerH} Z`}
                    fill="var(--primary)"
                    opacity={hover === null || hover === i ? 1 : 0.45}
                  />
                )}
                {/* Hit target: the full column, larger than the mark. */}
                <rect x={pad.left + i * slot} y={pad.top} width={slot} height={innerH} fill="transparent" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />
              </g>
            );
          })}
          {[0, data.length - 1].map((i) => (
            <text key={i} x={i === 0 ? pad.left : W - pad.right} y={H - 6} textAnchor={i === 0 ? 'start' : 'end'} fontSize="11" fill="var(--muted-foreground)">
              {data[i]?.date}
            </text>
          ))}
        </svg>
        {h && hover !== null && (
          <div
            className="pointer-events-none absolute top-2 z-10 rounded-md border bg-card px-3 py-2 text-xs shadow-lg"
            style={{ left: `${Math.min(80, Math.max(0, ((hover + 0.5) / data.length) * 100 - 10))}%` }}
            role="status"
          >
            <p className="font-semibold">{new Date(`${h.date}T00:00:00Z`).toLocaleDateString('en-NG', { dateStyle: 'medium', timeZone: 'UTC' })}</p>
            <p>{formatNaira(h.revenue)} · {h.orders} {h.orders === 1 ? 'order' : 'orders'}</p>
          </div>
        )}
      </div>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-xs font-medium text-primary">View as table</summary>
        <div className="mt-2 max-h-60 overflow-y-auto">
          <table className="w-full text-xs">
            <thead><tr><th className="text-left">Date</th><th className="text-right">Orders</th><th className="text-right">Revenue</th></tr></thead>
            <tbody>
              {data.filter((d) => d.orders > 0).map((d) => (
                <tr key={d.date}><td>{d.date}</td><td className="text-right">{d.orders}</td><td className="text-right">{formatNaira(d.revenue)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

export default function Dashboard() {
  const { data: me } = useMe();
  const [to, setTo] = useState(iso(new Date()));
  const [from, setFrom] = useState(iso(new Date(Date.now() - 29 * 86_400_000)));
  const canView = hasPermission(me, 'dashboard.view');
  const q = useQuery({
    queryKey: ['admin', 'dashboard', from, to],
    queryFn: () => api<DashboardDTO>(`/admin/dashboard?from=${from}&to=${to}`),
    enabled: canView,
  });

  if (!canView) {
    return (
      <div>
        <PageHeader title={`Welcome, ${me?.firstName ?? ''}`} description={`Signed in as ${me?.role?.name}.`} />
        <Card className="p-5 text-sm">Use the menu to open the tools your role can access.</Card>
      </div>
    );
  }

  const d = q.data;
  const days = d ? fillDays(d.range.from, d.range.to, d.salesByDay) : [];
  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description="Live figures from the store database."
        actions={
          <div className="flex items-end gap-2 text-sm">
            <label className="space-y-1"><span className="block text-xs text-muted-foreground">From</span><Input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} className="h-9" /></label>
            <label className="space-y-1"><span className="block text-xs text-muted-foreground">To</span><Input type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} className="h-9" /></label>
          </div>
        }
      />
      {q.isError && <Alert variant="error">{q.error.message}</Alert>}
      {!d ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-24" />)}</div>
      ) : (
        <>
          {d.totals.orders === 0 && (
            <Alert variant="info" title="No orders yet">Sales figures will fill in once checkout and payments go live (Phase 4). Catalog, customer and stock figures below are live.</Alert>
          )}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile label="Revenue (paid)" value={formatNaira(d.totals.revenue)} hint="Selected range" />
            <StatTile label="Orders" value={d.totals.orders} hint={`${d.totals.pendingOrders} open · ${d.totals.awaitingPaymentVerification} awaiting payment check`} />
            <StatTile label="Customers" value={d.totals.customers} hint={`${d.totals.newCustomers} new in range`} />
            <StatTile label="Products" value={d.totals.products} hint={`${d.totals.publishedProducts} published`} />
            <StatTile label="Low stock" value={d.totals.lowStock} tone={d.totals.lowStock ? 'warning' : undefined} hint={<Link to="/admin/inventory?filter=low" className="text-primary hover:underline">View items</Link>} />
            <StatTile label="Out of stock" value={d.totals.outOfStock} tone={d.totals.outOfStock ? 'critical' : undefined} hint={<Link to="/admin/inventory?filter=out" className="text-primary hover:underline">View items</Link>} />
          </div>

          <Card className="p-5">
            <h2 className="font-semibold">Revenue by day</h2>
            {d.salesByDay.length ? <RevenueChart data={days} /> : <p className="py-10 text-center text-sm text-muted-foreground">No paid orders in this range.</p>}
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <div>
              <h2 className="mb-2 font-semibold">Top sellers</h2>
              {d.topSellers.length ? (
                <Table minWidth={360} caption="Top selling products">
                  <thead><tr><Th>Product</Th><Th className="text-right">Qty</Th><Th className="text-right">Revenue</Th></tr></thead>
                  <tbody>{d.topSellers.map((t, i) => <tr key={i}><Td>{t.title}</Td><Td className="text-right tabular-nums">{t.quantity}</Td><Td className="text-right tabular-nums">{formatNaira(t.revenue)}</Td></tr>)}</tbody>
                </Table>
              ) : <Card className="p-5 text-sm text-muted-foreground">No sales in this range.</Card>}
            </div>
            <div>
              <h2 className="mb-2 font-semibold">Revenue by category</h2>
              {d.categoryRevenue.length ? (
                <Table minWidth={320} caption="Revenue by category">
                  <thead><tr><Th>Category</Th><Th className="text-right">Revenue</Th></tr></thead>
                  <tbody>{d.categoryRevenue.map((c) => <tr key={c.category}><Td>{c.category}</Td><Td className="text-right tabular-nums">{formatNaira(c.revenue)}</Td></tr>)}</tbody>
                </Table>
              ) : <Card className="p-5 text-sm text-muted-foreground">No sales in this range.</Card>}
            </div>
          </div>

          <div>
            <h2 className="mb-2 flex items-center gap-2 font-semibold"><AlertTriangle className="size-4 text-amber-500" /> Needs restocking</h2>
            {d.lowStockItems.length ? (
              <Table minWidth={420} caption="Low and out of stock items">
                <thead><tr><Th>SKU</Th><Th>Item</Th><Th className="text-right">Available</Th><Th className="text-right">Threshold</Th></tr></thead>
                <tbody>
                  {d.lowStockItems.map((l) => (
                    <tr key={l.inventoryId}>
                      <Td className="font-mono text-xs">{l.sku}</Td><Td>{l.title}</Td>
                      <Td className={`text-right font-semibold tabular-nums ${l.available <= 0 ? 'text-destructive' : 'text-amber-600'}`}>{l.available}</Td>
                      <Td className="text-right tabular-nums">{l.threshold}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            ) : <EmptyState icon={AlertTriangle} title="All stock levels are healthy" />}
          </div>
        </>
      )}
    </div>
  );
}
