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
import { ORDER_STATUSES, ORDER_STATUS_LABEL } from '@shared/orders';
import { DailyBars, HBars, MeasureToggle, ShareBar, fillDays } from '@/components/admin/charts';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const PAYMENT_LABEL: Record<string, string> = { PAYSTACK: 'Paystack (card, bank, USSD)', BANK_TRANSFER: 'Bank transfer' };

export default function Dashboard() {
  const { data: me } = useMe();
  const [to, setTo] = useState(iso(new Date()));
  const [from, setFrom] = useState(iso(new Date(Date.now() - 29 * 86_400_000)));
  const [measure, setMeasure] = useState<'revenue' | 'orders'>('revenue');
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
  const days = d ? fillDays(d.range.from, d.range.to, d.salesByDay, (date) => ({ date, revenue: '0', orders: 0 })) : [];
  const statusRows = d ? ORDER_STATUSES.map((st) => ({ key: st, label: ORDER_STATUS_LABEL[st], value: d.ordersByStatus.find((x) => x.status === st)?.count ?? 0 })).filter((r) => r.value > 0) : [];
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
            <Alert variant="info" title="No orders yet">Sales charts fill in as orders are paid. Catalog, customer and stock figures are live.</Alert>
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
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">{measure === 'revenue' ? 'Revenue by day' : 'Paid orders by day'}</h2>
              <MeasureToggle label="Measure" value={measure} onChange={setMeasure} options={[{ key: 'revenue', label: 'Revenue' }, { key: 'orders', label: 'Orders' }]} />
            </div>
            {d.salesByDay.length ? (
              measure === 'revenue' ? (
                <DailyBars label="Revenue" format={(n) => formatNaira(n)} data={days.map((x) => ({ date: x.date, value: Number(x.revenue) }))} detail={(i) => { const o = days[i]!.orders; return `${o} ${o === 1 ? 'order' : 'orders'}`; }} />
              ) : (
                <DailyBars label="Paid orders" format={(n) => String(Math.round(n))} data={days.map((x) => ({ date: x.date, value: x.orders }))} detail={(i) => formatNaira(days[i]!.revenue)} />
              )
            ) : <p className="py-10 text-center text-sm text-muted-foreground">No paid orders in this range.</p>}
          </Card>

          <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
            <Card className="p-5">
              <h2 className="mb-1 font-semibold">Orders by status</h2>
              <p className="mb-4 text-xs text-muted-foreground">Every order placed in this range, by where it is now.</p>
              {statusRows.length ? <HBars label="Orders by status" valueHead="Orders" format={(n) => String(n)} rows={statusRows} /> : <p className="py-6 text-center text-sm text-muted-foreground">No orders in this range.</p>}
            </Card>
            <Card className="p-5">
              <h2 className="mb-1 font-semibold">Payments by method</h2>
              <p className="mb-4 text-xs text-muted-foreground">Successful payments received in this range.</p>
              {d.paymentsByMethod.length ? (
                <ShareBar label="Payments by method" format={(n) => formatNaira(n)} parts={[...d.paymentsByMethod].sort((x, y) => (x.method === 'PAYSTACK' ? -1 : y.method === 'PAYSTACK' ? 1 : 0)).map((p) => ({ key: p.method, label: PAYMENT_LABEL[p.method] ?? p.method, value: Number(p.amount), count: p.count }))} />
              ) : <p className="py-6 text-center text-sm text-muted-foreground">No payments in this range.</p>}
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
            <Card className="p-5">
              <h2 className="mb-4 font-semibold">Top sellers <span className="text-xs font-normal text-muted-foreground">by units sold</span></h2>
              {d.topSellers.length ? (
                <HBars label="Top sellers by units sold" valueHead="Units" format={(n) => String(n)} rows={d.topSellers.map((t, i) => ({ key: t.productId ?? String(i), label: t.title, value: t.quantity, detail: `Revenue ${formatNaira(t.revenue)}` }))} />
              ) : <p className="py-6 text-center text-sm text-muted-foreground">No sales in this range.</p>}
            </Card>
            <Card className="p-5">
              <h2 className="mb-4 font-semibold">Revenue by category</h2>
              {d.categoryRevenue.length ? (
                <HBars label="Revenue by category" valueHead="Revenue" format={(n) => formatNaira(n)} rows={d.categoryRevenue.map((c) => ({ key: c.category, label: c.category, value: Number(c.revenue) }))} />
              ) : <p className="py-6 text-center text-sm text-muted-foreground">No sales in this range.</p>}
            </Card>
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
