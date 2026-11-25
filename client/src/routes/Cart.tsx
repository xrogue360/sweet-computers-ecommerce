import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useMutation } from '@tanstack/react-query';
import { ArrowRight, Bookmark, Lock, ShoppingCart, Tag, Trash2, Truck, X } from 'lucide-react';
import { toast } from 'sonner';
import { NIGERIAN_STATES, type CartLineDTO, type ShippingOptionDTO } from '@shared/cart';
import { TotalsTable } from '@/components/cart/Summary';
import { QuantityStepper } from '@/components/product/CartControls';
import { ProductImage, StockBadge } from '@/components/product/ProductBits';
import { ProductShelf } from '@/components/product/ProductShelf';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Alert, Card, EmptyState, Skeleton } from '@/components/ui/misc';
import { useApplyCoupon, useCart, useRemoveCartItem, useRemoveCoupon, useUpdateCartItem } from '@/hooks/useCart';
import { useDocumentMeta } from '@/hooks/useDocumentMeta';
import { useRecentlyViewed } from '@/hooks/useLocalList';
import { api } from '@/lib/api';
import { useRecommended } from '@/lib/catalog';
import { formatNaira } from '@/lib/utils';

const ISSUE_TEXT: Record<NonNullable<CartLineDTO['issue']>, string> = {
  unavailable: 'No longer available — please remove it.',
  out_of_stock: 'Out of stock — remove it or save it for later.',
  insufficient_stock: 'Not enough stock for this quantity.',
};

function Line({ line }: { line: CartLineDTO }) {
  const update = useUpdateCartItem();
  const remove = useRemoveCartItem();
  const busy = update.isPending || remove.isPending;
  const onErr = { onError: (e: Error) => toast.error(e.message) };
  return (
    <li className="flex gap-3 py-4 sm:gap-4" aria-busy={busy}>
      <Link to={`/product/${line.slug}`} className="w-20 shrink-0 overflow-hidden rounded-lg border sm:w-24">
        <ProductImage image={line.image} categorySlug={line.categorySlug} title={line.title} sizes="96px" />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Link to={`/product/${line.slug}`} className="line-clamp-2 font-medium hover:text-primary">{line.title}</Link>
            {line.variantName && <p className="text-sm text-muted-foreground">{line.variantName}</p>}
            <p className="text-xs text-muted-foreground">SKU {line.sku}</p>
          </div>
          <div className="text-right">
            <p className="font-semibold">{formatNaira(line.lineTotal)}</p>
            {line.quantity > 1 && <p className="text-xs text-muted-foreground">{formatNaira(line.unitPrice)} each</p>}
          </div>
        </div>
        {line.issue ? <p className="text-sm font-medium text-destructive">{ISSUE_TEXT[line.issue]}</p> : <StockBadge stock={line.stock} />}
        {line.promotion && !line.savedForLater && (
          <p className="text-xs font-medium text-success">{line.promotion.name}: −{formatNaira(line.promotion.discount)}</p>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {!line.savedForLater && !line.issue && (
            <QuantityStepper
              size="sm"
              value={line.quantity}
              max={Math.max(1, line.maxQuantity)}
              disabled={busy}
              label={`Quantity of ${line.title}`}
              onChange={(quantity) => quantity !== line.quantity && update.mutate({ id: line.id, quantity }, onErr)}
            />
          )}
          {line.savedForLater ? (
            <Button variant="outline" size="sm" disabled={busy || line.issue === 'unavailable'} onClick={() => update.mutate({ id: line.id, savedForLater: false }, onErr)}>
              <ShoppingCart /> Move to cart
            </Button>
          ) : (
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => update.mutate({ id: line.id, savedForLater: true }, onErr)}>
              <Bookmark /> Save for later
            </Button>
          )}
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => remove.mutate(line.id, onErr)} aria-label={`Remove ${line.title}`}>
            <Trash2 /> Remove
          </Button>
        </div>
      </div>
    </li>
  );
}

function CouponForm({ applied }: { applied: { code: string; description: string | null } | null }) {
  const [code, setCode] = useState('');
  const apply = useApplyCoupon();
  const remove = useRemoveCoupon();
  if (applied) {
    return (
      <div className="flex items-center justify-between rounded-lg border border-dashed border-success/50 bg-success/5 px-3 py-2 text-sm">
        <span className="flex items-center gap-2"><Tag className="size-4 text-success" /> <strong>{applied.code}</strong></span>
        <button type="button" onClick={() => remove.mutate()} className="grid size-7 place-items-center rounded hover:bg-muted" aria-label={`Remove coupon ${applied.code}`}>
          <X className="size-4" />
        </button>
      </div>
    );
  }
  return (
    <form
      className="space-y-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (code.trim()) apply.mutate(code.trim(), { onSuccess: () => { setCode(''); toast.success('Coupon applied'); } });
      }}
    >
      <label htmlFor="coupon" className="text-sm font-medium">Coupon code</label>
      <div className="flex gap-2">
        <Input id="coupon" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Enter code" className="h-10" aria-invalid={apply.isError} aria-describedby={apply.isError ? 'coupon-error' : undefined} />
        <Button type="submit" variant="outline" loading={apply.isPending}>Apply</Button>
      </div>
      {apply.isError && <p id="coupon-error" role="alert" className="text-sm text-destructive">{apply.error.message}</p>}
    </form>
  );
}

function DeliveryEstimate() {
  const [state, setState] = useState('');
  const [city, setCity] = useState('');
  const m = useMutation({
    mutationFn: () => api<{ option: ShippingOptionDTO | null }>('/cart/estimate', { method: 'POST', body: { state, city: city || undefined } }),
  });
  return (
    <details className="group rounded-lg border p-3 text-sm">
      <summary className="flex cursor-pointer list-none items-center gap-2 font-medium">
        <Truck className="size-4 text-primary" /> Estimate delivery
      </summary>
      <form className="mt-3 space-y-2" onSubmit={(e) => { e.preventDefault(); if (state) m.mutate(); }}>
        <select aria-label="State" value={state} onChange={(e) => setState(e.target.value)} className="h-10 w-full rounded-md border border-input bg-background px-2">
          <option value="">Choose state</option>
          {NIGERIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <Input aria-label="City (optional)" placeholder="City (optional)" value={city} onChange={(e) => setCity(e.target.value)} className="h-10" />
        <Button type="submit" size="sm" variant="outline" className="w-full" loading={m.isPending} disabled={!state}>Check</Button>
      </form>
      {m.data && (
        <p className="mt-2" role="status">
          {m.data.option ? (
            <>
              <strong>{Number(m.data.option.fee) === 0 ? 'Free' : formatNaira(m.data.option.fee)}</strong>
              {m.data.option.etaDays && ` · ${m.data.option.etaDays.min}–${m.data.option.etaDays.max} working days`}
              {m.data.option.details && <span className="block text-xs text-muted-foreground">{m.data.option.details}</span>}
            </>
          ) : (
            <span className="text-muted-foreground">Delivery to {state} isn’t available yet. You may be able to choose pickup at checkout.</span>
          )}
        </p>
      )}
    </details>
  );
}

export default function Cart() {
  useDocumentMeta({ title: 'Your cart', noindex: true });
  const { data: cart, isPending, isError, error } = useCart();
  const navigate = useNavigate();
  const viewed = useRecentlyViewed();
  const rec = useRecommended(viewed.ids);

  if (isPending) return <div className="mx-auto max-w-6xl px-4 py-10"><Skeleton className="h-96" /></div>;
  if (isError) return <div className="mx-auto max-w-6xl px-4 py-10"><Alert variant="error">{error.message}</Alert></div>;

  const empty = cart.lines.length === 0;
  return (
    <div className="pb-6">
      <div className="mx-auto max-w-6xl px-4 py-8">
        <h1 className="text-2xl font-bold text-navy dark:text-white sm:text-3xl">Your cart</h1>
        {cart.notices.map((n, i) => <Alert key={i} variant="info" className="mt-4">{n}</Alert>)}

        {empty ? (
          <div className="mt-6">
            <EmptyState icon={ShoppingCart} title="Your cart is empty">
              Browse our categories to find laptops, accessories, networking gear and more.
              <span className="mt-4 block"><Button asChild><Link to="/shop">Start shopping</Link></Button></span>
            </EmptyState>
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
            <section aria-label="Cart items">
              <ul className="divide-y rounded-xl border px-4">
                {cart.lines.map((l) => <Line key={l.id} line={l} />)}
              </ul>
            </section>
            <aside className="space-y-4 lg:sticky lg:top-36 lg:self-start" aria-label="Order summary">
              <Card className="space-y-4 p-5">
                <h2 className="text-lg font-semibold">Order summary</h2>
                <CouponForm applied={cart.coupon && !cart.couponIssue ? cart.coupon : null} />
                {cart.couponIssue && cart.coupon && (
                  <Alert variant="error" title={`Coupon ${cart.coupon.code} not applied`}>{cart.couponIssue}</Alert>
                )}
                {cart.hasPhysical && <DeliveryEstimate />}
                <TotalsTable totals={cart.totals} coupon={cart.coupon} promotions={cart.promotions} couponDiscount={cart.couponDiscount} />
                <Button size="lg" className="w-full" disabled={!cart.canCheckout} onClick={() => navigate('/checkout')}>
                  Checkout <ArrowRight />
                </Button>
                {!cart.canCheckout && <p className="text-sm text-destructive">Resolve the highlighted items to continue.</p>}
                <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
                  <Lock className="size-3.5" /> Prices and stock are re-checked at checkout.
                </p>
              </Card>
            </aside>
          </div>
        )}

        {cart.saved.length > 0 && (
          <section className="mt-10" aria-labelledby="saved-heading">
            <h2 id="saved-heading" className="mb-3 text-lg font-semibold">Saved for later ({cart.saved.length})</h2>
            <ul className="divide-y rounded-xl border px-4">
              {cart.saved.map((l) => <Line key={l.id} line={l} />)}
            </ul>
          </section>
        )}
      </div>
      <ProductShelf title={empty ? 'Popular right now' : 'You may also like'} products={rec.data} loading={rec.isPending} id="cart-recs" />
    </div>
  );
}
