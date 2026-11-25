import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, CheckCircle2, FileText, Printer, ShoppingBag, XCircle } from 'lucide-react';
import {
  FULFILMENT_FLOW,
  ORDER_STATUSES,
  ORDER_STATUS_LABEL,
  PAYMENT_STATUSES,
  PAYMENT_STATUS_LABEL,
  type AdminOrderDTO,
  type AdminOrderRow,
} from '@shared/orders';
import { PageHeader, Pager, SearchInput, Switch, Table, Td, Th, selectCls, textareaCls } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Alert, Badge, Card, EmptyState, Skeleton } from '@/components/ui/misc';
import { hasPermission, useMe } from '@/hooks/useAuth';
import { api } from '@/lib/api';
import { cn, formatNaira } from '@/lib/utils';

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Lagos' }) : '—');

function statusBadge(o: { status: AdminOrderRow['status']; paymentStatus: AdminOrderRow['paymentStatus'] }) {
  const v = o.status === 'CANCELLED' || o.status === 'REFUNDED' ? 'muted' : o.status === 'DELIVERED' ? 'success' : o.paymentStatus === 'PAID' ? 'default' : 'warning';
  return <Badge variant={v}>{ORDER_STATUS_LABEL[o.status]}</Badge>;
}
function paymentBadge(s: AdminOrderRow['paymentStatus']) {
  return <Badge variant={s === 'PAID' ? 'success' : s === 'AWAITING_VERIFICATION' ? 'warning' : 'muted'}>{PAYMENT_STATUS_LABEL[s]}</Badge>;
}

export function Orders() {
  const [params, setParams] = useSearchParams();
  const qs = new URLSearchParams(params);
  const q = useQuery({
    queryKey: ['admin', 'orders', qs.toString()],
    queryFn: () => api<{ orders: AdminOrderRow[]; total: number; page: number; pageCount: number }>(`/admin/orders?${qs}`),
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
      <PageHeader title="Orders" description="Unpaid orders release their stock automatically when their payment window passes." />
      <div className="mb-4 flex flex-wrap gap-2">
        <SearchInput value={params.get('q') ?? ''} onChange={(v) => set('q', v)} placeholder="Order number, name, email or phone" />
        <select aria-label="Order status" className={cn(selectCls, 'h-10 w-auto')} value={params.get('status') ?? ''} onChange={(e) => set('status', e.target.value || null)}>
          <option value="">All statuses</option>
          {ORDER_STATUSES.map((s) => <option key={s} value={s}>{ORDER_STATUS_LABEL[s]}</option>)}
        </select>
        <select aria-label="Payment status" className={cn(selectCls, 'h-10 w-auto')} value={params.get('payment') ?? ''} onChange={(e) => set('payment', e.target.value || null)}>
          <option value="">All payments</option>
          {PAYMENT_STATUSES.map((s) => <option key={s} value={s}>{PAYMENT_STATUS_LABEL[s]}</option>)}
        </select>
        <Button variant={params.get('attention') ? 'default' : 'outline'} size="sm" className="h-10" onClick={() => set('attention', params.get('attention') ? null : '1')}>Needs attention</Button>
      </div>
      {q.isPending ? <Skeleton className="h-96" /> : q.isError ? <Alert variant="error">{q.error.message}</Alert> : q.data.orders.length === 0 ? (
        <EmptyState icon={ShoppingBag} title="No orders found">Orders appear here as soon as customers check out.</EmptyState>
      ) : (
        <>
          <Table caption="Orders" minWidth={860}>
            <thead><tr><Th>Order</Th><Th>Customer</Th><Th>Placed</Th><Th>Status</Th><Th>Payment</Th><Th className="text-right">Total</Th></tr></thead>
            <tbody>
              {q.data.orders.map((o) => (
                <tr key={o.id} className="hover:bg-muted/30">
                  <Td>
                    <Link to={`/admin/orders/${o.id}`} className="font-mono font-semibold hover:text-primary">{o.orderNumber}</Link>
                    <span className="block text-xs text-muted-foreground">{o.itemCount} item{o.itemCount === 1 ? '' : 's'} · {o.deliveryMethod === 'PICKUP' ? 'Pickup' : o.deliveryMethod === 'DIGITAL' ? 'Digital' : 'Delivery'}</span>
                  </Td>
                  <Td>{o.customerName}<span className="block text-xs text-muted-foreground">{o.email}</span></Td>
                  <Td className="whitespace-nowrap">{when(o.placedAt)}</Td>
                  <Td>{statusBadge(o)}</Td>
                  <Td>{paymentBadge(o.paymentStatus)}<span className="block text-xs text-muted-foreground">{o.paymentMethod === 'PAYSTACK' ? 'Paystack' : 'Bank transfer'}</span></Td>
                  <Td className="text-right font-medium tabular-nums">{formatNaira(o.grandTotal)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Pager page={q.data.page} pageCount={q.data.pageCount} total={q.data.total} onPage={(p) => set('page', String(p))} />
        </>
      )}
    </div>
  );
}

function useOrderAction(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ path, body, method = 'POST' }: { path: string; body?: unknown; method?: string }) => api<{ order: AdminOrderDTO }>(`/admin/orders/${id}${path}`, { method, body }),
    onSuccess: (r) => {
      qc.setQueryData(['admin', 'order', id], r.order);
      qc.invalidateQueries({ queryKey: ['admin', 'orders'] });
      qc.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
    },
    onError: (e) => toast.error(e.message),
  });
}

function FulfilmentBox({ order }: { order: AdminOrderDTO }) {
  const act = useOrderAction(order.id);
  const flow = FULFILMENT_FLOW.filter((s) => (order.deliveryMethod === 'DELIVERY' ? true : order.deliveryMethod === 'PICKUP' ? !['SHIPPED', 'OUT_FOR_DELIVERY'].includes(s) : false));
  const at = flow.indexOf(order.status as (typeof flow)[number]);
  const next = flow.slice(at + 1);
  const [status, setStatus] = useState<string>(next[0] ?? '');
  const [note, setNote] = useState('');
  const [tracking, setTracking] = useState({ carrier: '', trackingReference: '', trackingUrl: '' });
  const [notify, setNotify] = useState(true);
  if (order.paymentStatus !== 'PAID' || ['CANCELLED', 'REFUNDED', 'RETURNED'].includes(order.status)) return null;
  if (order.deliveryMethod === 'DIGITAL') {
    return <Card className="p-5 text-sm"><h2 className="mb-1 font-semibold">Fulfilment</h2><p className="text-muted-foreground">Digital order — licences and downloads are handled under <Link to="/admin/digital" className="text-primary hover:underline">Digital delivery</Link>.</p></Card>;
  }
  if (!next.length) return <Card className="p-5 text-sm"><h2 className="mb-1 font-semibold">Fulfilment</h2><p className="text-muted-foreground">Complete.</p></Card>;
  const label = (s: string) => (order.deliveryMethod === 'PICKUP' && s === 'PACKED' ? 'Ready for pickup' : order.deliveryMethod === 'PICKUP' && s === 'DELIVERED' ? 'Collected' : ORDER_STATUS_LABEL[s as keyof typeof ORDER_STATUS_LABEL]);
  return (
    <Card className="space-y-3 p-5">
      <h2 className="font-semibold">Update fulfilment</h2>
      <Field id="f-status" label="Move to">
        {(a) => <select {...a} className={selectCls} value={status} onChange={(e) => setStatus(e.target.value)}>{next.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>}
      </Field>
      {order.deliveryMethod === 'DELIVERY' && status === 'SHIPPED' && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Field id="f-carrier" label="Courier (optional)">{(a) => <Input {...a} value={tracking.carrier} onChange={(e) => setTracking({ ...tracking, carrier: e.target.value })} />}</Field>
          <Field id="f-ref" label="Tracking number (optional)">{(a) => <Input {...a} value={tracking.trackingReference} onChange={(e) => setTracking({ ...tracking, trackingReference: e.target.value })} />}</Field>
          <Field id="f-url" label="Tracking link (optional)">{(a) => <Input {...a} type="url" value={tracking.trackingUrl} onChange={(e) => setTracking({ ...tracking, trackingUrl: e.target.value })} />}</Field>
        </div>
      )}
      <Field id="f-note" label="Note (optional, shown to the customer)">{(a) => <Input {...a} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />}</Field>
      <Switch checked={notify} onChange={setNotify} label="Email the customer" />
      <div>
        <Button
          loading={act.isPending}
          disabled={!status}
          onClick={() => act.mutate(
            { path: '/status', body: { status, note: note || undefined, notifyCustomer: notify, ...(status === 'SHIPPED' ? { carrier: tracking.carrier || undefined, trackingReference: tracking.trackingReference || undefined, trackingUrl: tracking.trackingUrl || '' } : {}) } },
            { onSuccess: () => { toast.success(`Marked as ${label(status)}`); setNote(''); } },
          )}
        >
          Save
        </Button>
      </div>
    </Card>
  );
}

function PaymentsBox({ order, canVerify }: { order: AdminOrderDTO; canVerify: boolean }) {
  const act = useOrderAction(order.id);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  return (
    <Card className="space-y-3 p-5">
      <h2 className="font-semibold">Payments</h2>
      <ul className="space-y-3 text-sm">
        {order.payments.map((p) => (
          <li key={p.id} className="rounded-lg border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">{p.method === 'PAYSTACK' ? 'Paystack' : 'Bank transfer'} · {formatNaira(p.amount)}</span>
              <Badge variant={p.status === 'SUCCESS' ? 'success' : p.status === 'PENDING_VERIFICATION' ? 'warning' : 'muted'}>{p.status.replace('_', ' ').toLowerCase()}</Badge>
            </div>
            <p className="mt-1 font-mono text-xs text-muted-foreground">Ref {p.reference}{p.channel ? ` · ${p.channel}` : ''}{p.isTestMode ? ' · TEST MODE' : ''}</p>
            {p.payerName && <p className="text-xs">Paid from: <strong>{p.payerName}</strong></p>}
            {p.paidAt && <p className="text-xs text-muted-foreground">Paid {when(p.paidAt)}</p>}
            {p.failureReason && <p className="text-xs text-muted-foreground">{p.failureReason}</p>}
            {canVerify && p.status === 'PENDING_VERIFICATION' && (
              <div className="mt-2 space-y-2">
                <p className="text-xs text-muted-foreground">Check your bank statement for {formatNaira(p.amount)}{p.method === 'BANK_TRANSFER' ? ` with reference ${order.orderNumber}` : ''} before confirming.</p>
                {rejecting === p.id ? (
                  <div className="space-y-2">
                    <Field id={`rj-${p.id}`} label="Reason (sent to the customer)">{(a) => <Input {...a} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
                    <div className="flex gap-2">
                      <Button size="sm" variant="destructive" loading={act.isPending} onClick={() => act.mutate({ path: `/payments/${p.id}/reject`, body: { reason } }, { onSuccess: () => { setRejecting(null); toast.success('Customer told the transfer wasn’t verified'); } })}>Send</Button>
                      <Button size="sm" variant="ghost" onClick={() => setRejecting(null)}>Back</Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <Button size="sm" loading={act.isPending} onClick={() => act.mutate({ path: `/payments/${p.id}/confirm` }, { onSuccess: () => toast.success('Payment confirmed — the customer has been emailed') })}><CheckCircle2 /> Confirm received</Button>
                    <Button size="sm" variant="outline" onClick={() => { setRejecting(p.id); setReason(''); }}><XCircle /> Not received</Button>
                  </div>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function CancelRefundBox({ order }: { order: AdminOrderDTO }) {
  const act = useOrderAction(order.id);
  const [mode, setMode] = useState<'cancel' | 'refund' | 'decline' | null>(null);
  const [reason, setReason] = useState('');
  const [restock, setRestock] = useState(true);
  const [amount, setAmount] = useState(order.totals.total);
  const closed = ['CANCELLED', 'REFUNDED'].includes(order.status);
  const shipped = ['SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(order.status);
  const paid = ['PAID', 'PARTIALLY_REFUNDED'].includes(order.paymentStatus);
  if (closed && !paid) return null;
  return (
    <Card className="space-y-3 p-5 text-sm">
      <h2 className="font-semibold">Cancel or refund</h2>
      {order.cancelRequestedAt && !closed && <Alert variant="info" title="Customer asked to cancel">{order.cancelReason || 'No reason given.'} ({when(order.cancelRequestedAt)})</Alert>}
      <div className="flex flex-wrap gap-2">
        {!closed && !shipped && <Button size="sm" variant="outline" onClick={() => { setMode('cancel'); setReason(order.cancelReason ?? ''); }}>Cancel order</Button>}
        {paid && <Button size="sm" variant="outline" onClick={() => { setMode('refund'); setReason(''); }}>Record a refund</Button>}
        {order.cancelRequestedAt && !closed && <Button size="sm" variant="ghost" onClick={() => { setMode('decline'); setReason(''); }}>Decline request</Button>}
      </div>
      {mode === 'cancel' && (
        <div className="space-y-2 rounded-lg border p-3">
          <Field id="c-reason" label="Reason (sent to the customer)">{(a) => <Input {...a} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
          {order.paymentStatus === 'PAID' && <Switch checked={restock} onChange={setRestock} label="Put the items back in stock" />}
          {order.paymentStatus === 'PAID' && <p className="text-xs text-muted-foreground">Cancelling doesn’t refund the money. Refund in the Paystack dashboard or by bank transfer, then use “Record a refund”.</p>}
          <div className="flex gap-2">
            <Button size="sm" variant="destructive" loading={act.isPending} onClick={() => act.mutate({ path: '/cancel', body: { reason, restock } }, { onSuccess: () => { setMode(null); toast.success('Order cancelled'); } })}>Cancel order</Button>
            <Button size="sm" variant="ghost" onClick={() => setMode(null)}>Back</Button>
          </div>
        </div>
      )}
      {mode === 'refund' && (
        <div className="space-y-2 rounded-lg border p-3">
          <p className="text-xs text-muted-foreground">Make the refund first (Paystack dashboard → Transactions → Refund, or a bank transfer). This records it and emails the customer.</p>
          <Field id="r-amount" label="Amount refunded (₦)">{(a) => <Input {...a} type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />}</Field>
          <Field id="r-note" label="How it was refunded">{(a) => <Input {...a} value={reason} placeholder="Refunded in the Paystack dashboard" onChange={(e) => setReason(e.target.value)} />}</Field>
          <div className="flex gap-2">
            <Button size="sm" loading={act.isPending} onClick={() => act.mutate({ path: '/refund', body: { amount, note: reason } }, { onSuccess: () => { setMode(null); toast.success('Refund recorded'); } })}>Record refund</Button>
            <Button size="sm" variant="ghost" onClick={() => setMode(null)}>Back</Button>
          </div>
        </div>
      )}
      {mode === 'decline' && (
        <div className="space-y-2 rounded-lg border p-3">
          <Field id="d-reason" label="Reason (kept on the order)">{(a) => <Input {...a} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
          <div className="flex gap-2">
            <Button size="sm" loading={act.isPending} onClick={() => act.mutate({ path: '/decline-cancel', body: { reason } }, { onSuccess: () => { setMode(null); toast.success('Request declined'); } })}>Decline</Button>
            <Button size="sm" variant="ghost" onClick={() => setMode(null)}>Back</Button>
          </div>
        </div>
      )}
    </Card>
  );
}

function NotesBox({ order }: { order: AdminOrderDTO }) {
  const act = useOrderAction(order.id);
  const [notes, setNotes] = useState(order.notes ?? '');
  return (
    <Card className="space-y-2 p-5">
      <label htmlFor="o-notes" className="font-semibold">Staff notes</label>
      <p className="text-xs text-muted-foreground">Only staff can see these.</p>
      <textarea id="o-notes" rows={4} className={textareaCls} value={notes} maxLength={5000} onChange={(e) => setNotes(e.target.value)} />
      <Button size="sm" variant="outline" loading={act.isPending} disabled={notes === (order.notes ?? '')} onClick={() => act.mutate({ path: '/notes', method: 'PATCH', body: { notes } }, { onSuccess: () => toast.success('Notes saved') })}>Save notes</Button>
    </Card>
  );
}

export function OrderDetail() {
  const { id = '' } = useParams();
  const { data: me } = useMe();
  const q = useQuery({ queryKey: ['admin', 'order', id], queryFn: () => api<{ order: AdminOrderDTO }>(`/admin/orders/${id}`).then((r) => r.order) });
  if (q.isPending) return <Skeleton className="h-[600px]" />;
  if (q.isError) return <Alert variant="error">{q.error.message}</Alert>;
  const o = q.data;
  const addr = o.shippingAddress;
  const canWrite = hasPermission(me, 'orders.write');
  const canRefund = hasPermission(me, 'orders.refund');
  const canVerify = hasPermission(me, 'payments.verify');
  return (
    <div className="space-y-5">
      <Link to="/admin/orders" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-primary"><ArrowLeft className="size-4" /> All orders</Link>
      <PageHeader
        title={`Order ${o.orderNumber}`}
        description={<span className="flex flex-wrap items-center gap-2">{statusBadge(o)} {paymentBadge(o.paymentStatus)} <span>Placed {when(o.placedAt)}</span></span>}
        actions={
          <div className="flex gap-2 print:hidden">
            {o.invoiceNumber && <Button asChild variant="outline" size="sm"><a href={`/api/orders/${o.orderNumber}/invoice?t=${o.accessToken}`} target="_blank" rel="noopener"><FileText /> Invoice</a></Button>}
            <Button variant="outline" size="sm" onClick={() => window.print()}><Printer /> Packing slip</Button>
          </div>
        }
      />
      {o.notes?.includes('⚠') && <Alert variant="error" title="Needs attention">{o.notes.split('\n').filter((l) => l.startsWith('⚠')).join(' ')}</Alert>}
      {o.payments.some((p) => p.isTestMode) && <Alert variant="info">This order was paid in Paystack <strong>test mode</strong> — no real money was taken.</Alert>}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-5">
          <Card className="p-5">
            <h2 className="mb-3 font-semibold">Items</h2>
            <Table caption="Order items" minWidth={520}>
              <thead><tr><Th>Item</Th><Th>SKU</Th><Th className="text-right">Qty</Th><Th className="text-right">Price</Th><Th className="text-right">Total</Th></tr></thead>
              <tbody>
                {o.items.map((i) => (
                  <tr key={i.id}>
                    <Td>{i.title}{i.variantName && <span className="block text-xs text-muted-foreground">{i.variantName}</span>}{i.productType === 'DIGITAL' && <Badge variant="muted" className="mt-1">Digital</Badge>}</Td>
                    <Td className="font-mono text-xs">{i.sku}</Td>
                    <Td className="text-right tabular-nums">{i.quantity}</Td>
                    <Td className="text-right tabular-nums">{formatNaira(i.unitPrice)}</Td>
                    <Td className="text-right tabular-nums">{formatNaira(i.lineTotal)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <dl className="ml-auto mt-3 grid max-w-xs grid-cols-2 gap-1 text-sm">
              <dt>Subtotal</dt><dd className="text-right">{formatNaira(o.totals.subtotal)}</dd>
              {Number(o.totals.discount) > 0 && <><dt>Discount{o.couponCode ? ` (${o.couponCode})` : ''}</dt><dd className="text-right">−{formatNaira(o.totals.discount)}</dd></>}
              {o.deliveryMethod !== 'DIGITAL' && <><dt>{o.deliveryMethod === 'PICKUP' ? 'Pickup' : 'Delivery'}</dt><dd className="text-right">{formatNaira(o.totals.shipping)}</dd></>}
              <dt className="font-bold">Total</dt><dd className="text-right font-bold">{formatNaira(o.totals.total)}</dd>
            </dl>
          </Card>
          {canWrite && <div className="print:hidden"><FulfilmentBox key={o.status} order={o} /></div>}
          <Card className="p-5 print:hidden">
            <h2 className="mb-3 font-semibold">History</h2>
            <ul className="space-y-2 border-l pl-4 text-sm">
              {[...o.staffHistory].reverse().map((h, i) => (
                <li key={i}>
                  <span className="font-medium">{ORDER_STATUS_LABEL[h.status]}</span> <span className="text-muted-foreground">· {when(h.createdAt)}{h.actor ? ` · ${h.actor}` : ''}</span>
                  {h.note && <span className="block text-muted-foreground">{h.note}</span>}
                </li>
              ))}
            </ul>
          </Card>
        </div>
        <div className="space-y-5">
          <Card className="space-y-1 p-5 text-sm">
            <h2 className="mb-1 font-semibold">Customer</h2>
            <p className="font-medium">{o.customerName}</p>
            <p><a href={`mailto:${o.email}`} className="text-primary hover:underline">{o.email}</a></p>
            <p><a href={`tel:${o.phone}`} className="text-primary hover:underline">{o.phone}</a></p>
            <p className="text-xs text-muted-foreground">{o.userId ? 'Registered customer' : 'Guest checkout'}</p>
          </Card>
          <Card className="space-y-1 p-5 text-sm">
            <h2 className="mb-1 font-semibold">{o.pickupLocation ? 'Pickup' : o.deliveryMethod === 'DIGITAL' ? 'Digital delivery' : 'Deliver to'}</h2>
            {o.pickupLocation && <p>{o.pickupLocation.name} — {o.pickupLocation.address}, {o.pickupLocation.city}</p>}
            {addr && <><p className="font-medium">{addr.fullName}</p><p>{[addr.line1, addr.line2, addr.city, addr.state].filter(Boolean).join(', ')}</p>{addr.landmark && <p>Landmark: {addr.landmark}</p>}<p>{addr.phone}</p></>}
            {o.deliveryInstructions && <p className="pt-1 text-muted-foreground">Note: {o.deliveryInstructions}</p>}
            {o.shipments.map((s, i) => (s.trackingReference || s.trackingUrl) && (
              <p key={i} className="pt-1 text-xs">Tracking: {s.carrier !== 'internal' ? `${s.carrier} ` : ''}{s.trackingReference}{s.trackingUrl && <> · <a href={s.trackingUrl} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">link</a></>}</p>
            ))}
          </Card>
          <div className="print:hidden"><PaymentsBox order={o} canVerify={canVerify} /></div>
          {canRefund && <div className="print:hidden"><CancelRefundBox key={o.status + o.paymentStatus} order={o} /></div>}
          {canWrite && <div className="print:hidden"><NotesBox key={o.notes ?? ''} order={o} /></div>}
        </div>
      </div>
    </div>
  );
}
