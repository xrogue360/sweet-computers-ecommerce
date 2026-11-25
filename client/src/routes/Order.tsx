import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CheckCircle2, Clock, Copy, CreditCard, Download, FileText, Landmark, MapPin, Package, Store, Truck, XCircle } from 'lucide-react';
import { ORDER_STATUS_LABEL, PAYMENT_STATUS_LABEL, transferSentSchema, type OrderDTO } from '@shared/orders';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Alert, Badge, Card, Skeleton } from '@/components/ui/misc';
import { useMe } from '@/hooks/useAuth';
import { useDocumentMeta } from '@/hooks/useDocumentMeta';
import { api } from '@/lib/api';
import { applyServerErrors } from '@/lib/forms';
import { cn, formatNaira } from '@/lib/utils';
import { toast } from 'sonner';

const when = (iso: string) => new Date(iso).toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Lagos' });

export function statusVariant(o: Pick<OrderDTO, 'status' | 'paymentStatus'>): 'success' | 'warning' | 'muted' | 'default' {
  if (o.status === 'CANCELLED' || o.status === 'REFUNDED') return 'muted';
  if (o.status === 'DELIVERED') return 'success';
  if (o.paymentStatus === 'PAID') return 'default';
  return 'warning';
}

function CopyButton({ value, label }: { value: string; label: string }) {
  return (
    <button
      type="button"
      onClick={() => navigator.clipboard?.writeText(value).then(() => toast.success(`${label} copied`), () => undefined)}
      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium text-primary hover:bg-primary/10"
      aria-label={`Copy ${label}`}
    >
      <Copy className="size-3" /> Copy
    </button>
  );
}

type TransferForm = z.input<typeof transferSentSchema>;

function BankTransferPanel({ order, path }: { order: OrderDTO; path: string }) {
  const qc = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const { register, handleSubmit, setError, formState: { errors } } = useForm<TransferForm>({ resolver: zodResolver(transferSentSchema), defaultValues: { payerName: order.customerName } });
  const sent = useMutation({
    mutationFn: (body: TransferForm) => api<{ order: OrderDTO }>(`${path}/transfer-sent${tokenQs(order)}`, { method: 'POST', body }),
    onSuccess: (r) => qc.setQueryData(['order', order.orderNumber], r.order),
  });
  const b = order.bankTransfer;
  if (!b) return <Alert variant="error">Bank details aren’t available right now. Please contact us to complete payment for order {order.orderNumber}.</Alert>;
  return (
    <div className="space-y-4">
      <div className="rounded-lg border bg-secondary/40 p-4 text-sm">
        <p className="mb-3 font-semibold">Transfer exactly {formatNaira(order.totals.total)} to:</p>
        <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1.5">
          <dt className="text-muted-foreground">Bank</dt><dd className="font-medium">{b.bankName}</dd>
          <dt className="text-muted-foreground">Account name</dt><dd className="font-medium">{b.accountName}</dd>
          <dt className="text-muted-foreground">Account number</dt><dd className="flex items-center gap-2 font-mono text-base font-semibold">{b.accountNumber} <CopyButton value={b.accountNumber} label="Account number" /></dd>
          <dt className="text-muted-foreground">Amount</dt><dd className="flex items-center gap-2 font-semibold">{formatNaira(order.totals.total)} <CopyButton value={order.totals.total} label="Amount" /></dd>
          <dt className="text-muted-foreground">Reference</dt><dd className="flex items-center gap-2 font-mono font-semibold">{order.orderNumber} <CopyButton value={order.orderNumber} label="Reference" /></dd>
        </dl>
        {b.instructions && <p className="mt-3 whitespace-pre-line text-muted-foreground">{b.instructions}</p>}
        {order.reservationExpiresAt && <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground"><Clock className="size-3.5" /> We’re holding your items until {when(order.reservationExpiresAt)}.</p>}
      </div>
      <form
        noValidate
        onSubmit={handleSubmit(async (v) => {
          setFormError(null);
          try {
            await sent.mutateAsync(v);
            toast.success('Thanks — we’ll verify your transfer shortly.');
          } catch (err) {
            setFormError(applyServerErrors(err, setError));
          }
        })}
        className="space-y-3"
      >
        <p className="text-sm font-medium">Already paid? Let us know so we can verify it.</p>
        {formError && <Alert variant="error">{formError}</Alert>}
        <Field id="payer" label="Name on the account you paid from" error={errors.payerName?.message}>
          {(a) => <Input {...a} autoComplete="name" {...register('payerName')} />}
        </Field>
        <Field id="tnote" label="Note (optional)" error={errors.note?.message} hint="E.g. the bank you paid from or the time of the transfer">
          {(a) => <Input {...a} maxLength={500} {...register('note')} />}
        </Field>
        <Button type="submit" loading={sent.isPending}>I’ve made the transfer</Button>
      </form>
    </div>
  );
}

const tokenQs = (o: Pick<OrderDTO, 'accessToken'>) => `?t=${encodeURIComponent(o.accessToken)}`;

function PaymentPanel({ order, path, payFailed }: { order: OrderDTO; path: string; payFailed: boolean }) {
  const pay = useMutation({ mutationFn: () => api<{ authorizationUrl: string }>(`${path}/pay${tokenQs(order)}`, { method: 'POST' }) });
  const lastFailed = order.payments.find((p) => p.method === 'PAYSTACK')?.status === 'FAILED';

  if (order.paymentStatus === 'PAID') {
    const p = order.payments.find((x) => x.status === 'SUCCESS');
    return (
      <Alert variant="success" title="Paid">
        {formatNaira(order.totals.total)} received{p?.paidAt ? ` on ${when(p.paidAt)}` : ''}{p?.channel ? ` (${p.channel})` : ''}.
        {p?.isTestMode && <span className="mt-1 block font-semibold">Test mode — no real money was taken.</span>}
      </Alert>
    );
  }
  if (order.paymentStatus === 'AWAITING_VERIFICATION') {
    return <Alert variant="info" title="Payment being verified">Thanks! Our team is confirming your payment. We’ll email {order.email} as soon as it’s verified.</Alert>;
  }
  if (order.status === 'CANCELLED') return null;
  if (order.paymentMethod === 'BANK_TRANSFER') return order.can.reportTransfer ? <BankTransferPanel order={order} path={path} /> : null;
  return (
    <div className="space-y-3">
      {(payFailed || lastFailed) && <Alert variant="error" title="Payment not completed">Your order is saved, but the payment didn’t go through. You can try again below — you haven’t been charged for a failed attempt.</Alert>}
      {pay.isError && <Alert variant="error">{pay.error.message}</Alert>}
      {order.reservationExpiresAt && <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><Clock className="size-4" /> Complete payment by {when(order.reservationExpiresAt)} to keep your items.</p>}
      {order.can.pay ? (
        <Button size="lg" loading={pay.isPending} onClick={async () => window.location.assign((await pay.mutateAsync()).authorizationUrl)}>
          <CreditCard /> Pay {formatNaira(order.totals.total)} with Paystack
        </Button>
      ) : (
        <Alert variant="info">Card payment isn’t available right now. Please contact us to complete this order.</Alert>
      )}
      {order.paystackMode === 'test' && <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">Test mode — no real money is taken.</p>}
    </div>
  );
}

function CancelBox({ order, path }: { order: OrderDTO; path: string }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const cancel = useMutation({
    mutationFn: () => api<{ order: OrderDTO }>(`${path}/cancel${tokenQs(order)}`, { method: 'POST', body: { reason: reason || undefined } }),
    onSuccess: (r) => {
      qc.setQueryData(['order', order.orderNumber], r.order);
      setOpen(false);
      toast.success(order.can.cancel ? 'Order cancelled' : 'Cancellation requested — we’ll be in touch.');
    },
  });
  if (!order.can.cancel && !order.can.requestCancel) return null;
  return (
    <div className="text-sm">
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="font-medium text-destructive hover:underline">
          {order.can.cancel ? 'Cancel this order' : 'Request cancellation'}
        </button>
      ) : (
        <div className="space-y-2 rounded-lg border p-3">
          <p>{order.can.cancel ? 'Cancel this order? Your items will be released.' : 'Ask us to cancel? Our team will confirm and arrange your refund.'}</p>
          <Field id="creason" label="Reason (optional)">{(a) => <Input {...a} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />}</Field>
          {cancel.isError && <Alert variant="error">{cancel.error.message}</Alert>}
          <div className="flex gap-2">
            <Button variant="destructive" size="sm" loading={cancel.isPending} onClick={() => cancel.mutate()}>{order.can.cancel ? 'Yes, cancel order' : 'Send request'}</Button>
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>Keep order</Button>
          </div>
        </div>
      )}
    </div>
  );
}

const STEPS_DELIVERY = ['PENDING_PAYMENT', 'PAYMENT_CONFIRMED', 'PROCESSING', 'PACKED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;
const STEPS_PICKUP = ['PENDING_PAYMENT', 'PAYMENT_CONFIRMED', 'PROCESSING', 'PACKED', 'DELIVERED'] as const;
const STEPS_DIGITAL = ['PENDING_PAYMENT', 'PAYMENT_CONFIRMED'] as const;

function Progress({ order }: { order: OrderDTO }) {
  if (['CANCELLED', 'REFUNDED', 'RETURNED'].includes(order.status)) return null;
  const steps: readonly string[] = order.deliveryMethod === 'PICKUP' ? STEPS_PICKUP : order.deliveryMethod === 'DIGITAL' ? STEPS_DIGITAL : STEPS_DELIVERY;
  const at = steps.indexOf(order.status);
  const label = (s: string) => (order.deliveryMethod === 'PICKUP' && s === 'PACKED' ? 'Ready for pickup' : order.deliveryMethod === 'PICKUP' && s === 'DELIVERED' ? 'Collected' : ORDER_STATUS_LABEL[s as keyof typeof ORDER_STATUS_LABEL]);
  return (
    <ol className="grid gap-2 sm:flex sm:gap-0" aria-label="Order progress">
      {steps.map((s, i) => (
        <li key={s} className="flex items-center gap-2 sm:flex-1 sm:flex-col sm:text-center" aria-current={i === at ? 'step' : undefined}>
          <span className={cn('grid size-6 shrink-0 place-items-center rounded-full border text-[10px] font-bold', i <= at ? 'border-success bg-success text-white' : 'text-muted-foreground')}>
            {i <= at ? <CheckCircle2 className="size-4" /> : i + 1}
          </span>
          <span className={cn('text-xs', i === at ? 'font-semibold' : 'text-muted-foreground')}>{label(s)}</span>
        </li>
      ))}
    </ol>
  );
}

export default function OrderPage() {
  const { orderNumber = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const { data: me } = useMe();
  const qc = useQueryClient();
  const token = params.get('t') ?? '';
  const reference = params.get('reference') ?? params.get('trxref');
  const path = `/orders/${encodeURIComponent(orderNumber)}`;
  useDocumentMeta({ title: `Order ${orderNumber}`, noindex: true });

  const q = useQuery({
    queryKey: ['order', orderNumber],
    queryFn: () => api<{ order: OrderDTO }>(`${path}${token ? `?t=${encodeURIComponent(token)}` : ''}`).then((r) => r.order),
    retry: false,
  });

  // Back from Paystack: confirm the payment server-side, then tidy the URL.
  const verified = useRef(false);
  const verify = useMutation({
    mutationFn: (ref: string) => api<{ order: OrderDTO }>(`${path}/verify-payment?t=${encodeURIComponent(token)}`, { method: 'POST', body: { reference: ref } }),
    onSuccess: (r) => {
      qc.setQueryData(['order', orderNumber], r.order);
      if (r.order.paymentStatus === 'PAID') toast.success('Payment received — thank you!');
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['cart'] });
      qc.invalidateQueries({ queryKey: ['account', 'orders'] });
      const next = new URLSearchParams(params);
      next.delete('reference');
      next.delete('trxref');
      setParams(next, { replace: true });
    },
  });
  useEffect(() => {
    if (reference && !verified.current) {
      verified.current = true;
      verify.mutate(reference);
    }
  }, [reference, verify]);

  if (q.isPending || verify.isPending) {
    return (
      <div className="mx-auto max-w-4xl space-y-4 px-4 py-8">
        {verify.isPending && <p role="status" className="text-sm text-muted-foreground">Confirming your payment with Paystack…</p>}
        <Skeleton className="h-10 w-60" />
        <Skeleton className="h-72" />
      </div>
    );
  }
  if (q.isError) {
    return (
      <div className="mx-auto max-w-xl px-4 py-12">
        <Alert variant="error" title="Order not found">{q.error.message}</Alert>
        <div className="mt-4 flex gap-2">
          {me ? <Button asChild><Link to="/account/orders">My orders</Link></Button> : <Button asChild><Link to={`/login?next=${encodeURIComponent(`/order/${orderNumber}`)}`}>Sign in</Link></Button>}
          <Button asChild variant="ghost"><Link to="/shop">Continue shopping</Link></Button>
        </div>
      </div>
    );
  }

  const o = q.data;
  const just = o.history.length <= 2 && Date.now() - new Date(o.placedAt).getTime() < 30 * 60_000;
  const addr = o.shippingAddress;
  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy dark:text-white">Order {o.orderNumber}</h1>
          <p className="text-sm text-muted-foreground">Placed {when(o.placedAt)} · {o.email}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge variant={statusVariant(o)}>{o.deliveryMethod === 'PICKUP' && o.status === 'PACKED' ? 'Ready for pickup' : ORDER_STATUS_LABEL[o.status]}</Badge>
          <Badge variant={o.paymentStatus === 'PAID' ? 'success' : 'muted'}>{PAYMENT_STATUS_LABEL[o.paymentStatus]}</Badge>
        </div>
      </div>

      {just && o.paymentStatus === 'PAID' && <Alert variant="success" className="mb-4" title="Thank you for your order!">We’ve emailed a confirmation to {o.email}.</Alert>}
      {o.status === 'CANCELLED' && <Alert variant="info" className="mb-4" title="This order was cancelled">{o.history.at(-1)?.note ?? ''}</Alert>}
      {o.cancelRequestedAt && o.status !== 'CANCELLED' && <Alert variant="info" className="mb-4">You’ve asked us to cancel this order. Our team will be in touch.</Alert>}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-6">
          {o.status !== 'CANCELLED' && (
          <Card className="space-y-4 p-5">
            <h2 className="flex items-center gap-2 font-semibold">{o.paymentMethod === 'PAYSTACK' ? <CreditCard className="size-4" /> : <Landmark className="size-4" />} Payment</h2>
            <PaymentPanel order={o} path={path} payFailed={params.get('payfail') === '1'} />
          </Card>
          )}

          <Card className="space-y-4 p-5">
            <h2 className="font-semibold">{o.status === 'CANCELLED' ? 'History' : 'Progress'}</h2>
            <Progress order={o} />
            {o.shipments.filter((s) => s.trackingReference || s.trackingUrl).map((s, i) => (
              <p key={i} className="flex flex-wrap items-center gap-2 text-sm">
                <Truck className="size-4 text-primary" />
                {s.carrier !== 'internal' && <span>{s.carrier}</span>}
                {s.trackingReference && <span className="font-mono">{s.trackingReference}</span>}
                {s.trackingUrl && <a href={s.trackingUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-primary hover:underline">Track shipment</a>}
              </p>
            ))}
            <details className="text-sm">
              <summary className="cursor-pointer font-medium text-primary">Order history</summary>
              <ul className="mt-2 space-y-1.5 border-l pl-4">
                {[...o.history].reverse().map((h, i) => (
                  <li key={i}><span className="font-medium">{ORDER_STATUS_LABEL[h.status]}</span> <span className="text-muted-foreground">· {when(h.createdAt)}</span>{h.note && <span className="block text-muted-foreground">{h.note}</span>}</li>
                ))}
              </ul>
            </details>
          </Card>

          <Card className="p-5">
            <h2 className="mb-3 flex items-center gap-2 font-semibold"><Package className="size-4" /> Items</h2>
            <ul className="divide-y">
              {o.items.map((i) => (
                <li key={i.id} className="flex items-center gap-3 py-3 text-sm">
                  <div className="size-14 shrink-0 overflow-hidden rounded border bg-muted">{i.imageUrl && <img src={i.imageUrl} alt="" className="size-full object-contain" loading="lazy" />}</div>
                  <div className="min-w-0 flex-1">
                    {i.slug ? <Link to={`/product/${i.slug}`} className="line-clamp-2 font-medium hover:text-primary">{i.title}</Link> : <p className="line-clamp-2 font-medium">{i.title}</p>}
                    <p className="text-xs text-muted-foreground">{i.variantName ? `${i.variantName} · ` : ''}{formatNaira(i.unitPrice)} × {i.quantity}</p>
                  </div>
                  <p className="font-medium">{formatNaira(i.lineTotal)}</p>
                </li>
              ))}
            </ul>
            {o.paymentStatus === 'PAID' && o.items.some((i) => i.productType === 'DIGITAL') && (
              <Button asChild variant="outline" size="sm" className="mt-3"><Link to="/account/downloads"><Download /> Go to downloads</Link></Button>
            )}
          </Card>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-36 lg:self-start">
          <Card className="space-y-2 p-5 text-sm">
            <h2 className="mb-1 font-semibold">Summary</h2>
            <div className="flex justify-between"><span>Subtotal</span><span>{formatNaira(o.totals.subtotal)}</span></div>
            {Number(o.totals.discount) > 0 && <div className="flex justify-between text-success"><span>Discount{o.couponCode ? ` (${o.couponCode})` : ''}</span><span>−{formatNaira(o.totals.discount)}</span></div>}
            {o.deliveryMethod !== 'DIGITAL' && <div className="flex justify-between"><span>{o.deliveryMethod === 'PICKUP' ? 'Pickup' : 'Delivery'}</span><span>{Number(o.totals.shipping) > 0 ? formatNaira(o.totals.shipping) : 'Free'}</span></div>}
            <div className="flex justify-between border-t pt-2 text-base font-bold"><span>Total</span><span>{formatNaira(o.totals.total)}</span></div>
            {o.invoiceNumber && (
              <a href={`/api${path}/invoice${tokenQs(o)}`} target="_blank" rel="noopener" className="mt-2 inline-flex items-center gap-1.5 font-medium text-primary hover:underline">
                <FileText className="size-4" /> Invoice {o.invoiceNumber}
              </a>
            )}
          </Card>
          <Card className="space-y-1 p-5 text-sm">
            {o.pickupLocation ? (
              <>
                <h2 className="mb-1 flex items-center gap-2 font-semibold"><Store className="size-4" /> Pickup</h2>
                <p className="font-medium">{o.pickupLocation.name}</p>
                <p className="text-muted-foreground">{o.pickupLocation.address}, {o.pickupLocation.city}, {o.pickupLocation.state}</p>
                {o.pickupLocation.openingHours && <p className="text-muted-foreground">{o.pickupLocation.openingHours}</p>}
                {o.pickupLocation.phone && <p className="text-muted-foreground">{o.pickupLocation.phone}</p>}
              </>
            ) : addr ? (
              <>
                <h2 className="mb-1 flex items-center gap-2 font-semibold"><MapPin className="size-4" /> Delivery address</h2>
                <p className="font-medium">{addr.fullName}</p>
                <p className="text-muted-foreground">{[addr.line1, addr.line2, addr.city, addr.state].filter(Boolean).join(', ')}</p>
                {addr.landmark && <p className="text-muted-foreground">Landmark: {addr.landmark}</p>}
                <p className="text-muted-foreground">{addr.phone}</p>
              </>
            ) : (
              <>
                <h2 className="mb-1 flex items-center gap-2 font-semibold"><Download className="size-4" /> Digital delivery</h2>
                <p className="text-muted-foreground">Delivered to your account and email after payment.</p>
              </>
            )}
            {o.deliveryInstructions && <p className="pt-1 text-xs text-muted-foreground">Note: {o.deliveryInstructions}</p>}
          </Card>
          <CancelBox order={o} path={path} />
          {!me && (
            <p className="text-xs text-muted-foreground">
              Bookmark this page or keep the email we sent — it’s how you get back to this order. <Link to="/register" className="font-medium text-primary hover:underline">Create an account</Link> to see future orders in one place.
            </p>
          )}
          {o.status === 'CANCELLED' && <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><XCircle className="size-3.5" /> Cancelled orders can’t be restarted — add the items to your cart again to reorder.</p>}
        </aside>
      </div>
    </div>
  );
}
