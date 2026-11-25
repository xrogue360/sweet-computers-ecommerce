import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { Check, ChevronLeft, CreditCard, Landmark, Lock, MapPin, Package, Store, Truck } from 'lucide-react';
import {
  addressSchema,
  contactSchema,
  type AddressDTO,
  type CheckoutOptionsDTO,
  type CheckoutQuoteInput,
  type ContactInput,
  type QuoteDTO,
} from '@shared/cart';
import type { PaymentMethodKey, PlaceOrderResult } from '@shared/orders';
import { AddressFields, type AddressFormValues } from '@/components/checkout/AddressFields';
import { TotalsTable } from '@/components/cart/Summary';
import { ProductImage } from '@/components/product/ProductBits';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Alert, Card, Skeleton } from '@/components/ui/misc';
import { useMe } from '@/hooks/useAuth';
import { useCart } from '@/hooks/useCart';
import { useDocumentMeta } from '@/hooks/useDocumentMeta';
import { ApiError, api } from '@/lib/api';
import { applyServerErrors } from '@/lib/forms';
import { cn, formatNaira } from '@/lib/utils';

/** Checkout draft, kept in this browser tab only (sessionStorage) so a refresh doesn't lose progress. */
interface Draft {
  contact?: ContactInput;
  deliveryMethod?: 'DELIVERY' | 'PICKUP' | 'DIGITAL';
  address?: AddressFormValues;
  saveAddress?: boolean;
  pickupLocationId?: string;
  deliveryInstructions?: string;
}
const DRAFT_KEY = 'sc-checkout';
const readDraft = (): Draft => {
  try {
    return JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? '{}') as Draft;
  } catch {
    return {};
  }
};
const writeDraft = (d: Draft) => {
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d));
  } catch {
    /* storage unavailable */
  }
};

const STEPS = ['Details', 'Delivery', 'Review', 'Payment'] as const;
type Step = 0 | 1 | 2 | 3;

function Stepper({ step }: { step: Step }) {
  return (
    <ol className="flex items-center gap-2 text-sm" aria-label="Checkout progress">
      {STEPS.map((s, i) => (
        <li key={s} className="flex items-center gap-2" aria-current={i === step ? 'step' : undefined}>
          <span
            className={cn(
              'grid size-7 place-items-center rounded-full border text-xs font-bold',
              i < step && 'border-success bg-success text-white',
              i === step && 'border-primary bg-primary text-white',
              i > step && 'text-muted-foreground',
            )}
          >
            {i < step ? <Check className="size-4" /> : i + 1}
          </span>
          <span className={cn('hidden sm:inline', i === step ? 'font-semibold' : 'text-muted-foreground')}>{s}</span>
          {i < STEPS.length - 1 && <span className="h-px w-4 bg-border sm:w-8" aria-hidden />}
        </li>
      ))}
    </ol>
  );
}

function ContactStep({ draft, onNext }: { draft: Draft; onNext: (c: ContactInput) => void }) {
  const { data: me } = useMe();
  const { register, handleSubmit, formState: { errors } } = useForm<ContactInput>({
    resolver: zodResolver(contactSchema),
    defaultValues: draft.contact ?? (me ? { fullName: `${me.firstName} ${me.lastName}`, email: me.email, phone: me.phone ?? '' } : undefined),
  });
  return (
    <Card className="p-5 sm:p-6">
      <h2 className="text-lg font-semibold">Contact details</h2>
      {!me && (
        <p className="mt-1 text-sm text-muted-foreground">
          Have an account? <Link to="/login?next=/checkout" className="font-semibold text-primary hover:underline">Sign in</Link> for faster checkout and order tracking — or continue as a guest.
        </p>
      )}
      <form onSubmit={handleSubmit(onNext)} noValidate className="mt-5 space-y-4">
        <Field id="c-name" label="Full name" error={errors.fullName?.message}>
          {(a) => <Input {...a} autoComplete="name" {...register('fullName')} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="c-email" label="Email address" error={errors.email?.message} hint="Order updates are sent here">
            {(a) => <Input {...a} type="email" autoComplete="email" readOnly={Boolean(me)} {...register('email')} />}
          </Field>
          <Field id="c-phone" label="Phone number" error={errors.phone?.message}>
            {(a) => <Input {...a} type="tel" inputMode="tel" autoComplete="tel" {...register('phone')} />}
          </Field>
        </div>
        <Button type="submit" size="lg" className="w-full sm:w-auto">Continue to delivery</Button>
      </form>
    </Card>
  );
}

const deliveryForm = z
  .object({
    deliveryMethod: z.enum(['DELIVERY', 'PICKUP', 'DIGITAL']),
    address: addressSchema.omit({ label: true, isDefault: true }).optional(),
    pickupLocationId: z.string().optional(),
    saveAddress: z.boolean().optional(),
    deliveryInstructions: z.string().max(500).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.deliveryMethod === 'PICKUP' && !v.pickupLocationId) ctx.addIssue({ code: 'custom', path: ['pickupLocationId'], message: 'Choose a pickup location' });
  });
type DeliveryForm = z.input<typeof deliveryForm>;

function DeliveryStep({
  draft,
  options,
  digitalOnly,
  onBack,
  onNext,
}: {
  draft: Draft;
  options: CheckoutOptionsDTO;
  digitalOnly: boolean;
  onBack: () => void;
  onNext: (d: DeliveryForm) => void;
}) {
  const { data: me } = useMe();
  const addresses = useQuery({
    queryKey: ['account', 'addresses'],
    queryFn: () => api<{ addresses: AddressDTO[] }>('/account/addresses').then((r) => r.addresses),
    enabled: Boolean(me),
  });
  const defaultMethod = digitalOnly ? 'DIGITAL' : draft.deliveryMethod === 'PICKUP' ? 'PICKUP' : 'DELIVERY';
  const { register, handleSubmit, watch, setValue, unregister, formState: { errors } } = useForm<DeliveryForm>({
    resolver: zodResolver(deliveryForm),
    shouldUnregister: true,
    defaultValues: {
      deliveryMethod: defaultMethod,
      // Default the recipient to the contact person entered in step 1.
      address: (draft.address ?? { fullName: draft.contact?.fullName ?? '', phone: draft.contact?.phone ?? '' }) as DeliveryForm['address'],
      pickupLocationId: draft.pickupLocationId,
      deliveryInstructions: draft.deliveryInstructions,
      saveAddress: draft.saveAddress ?? false,
    },
  });
  const method = watch('deliveryMethod');
  useEffect(() => {
    if (method !== 'DELIVERY') unregister('address');
  }, [method, unregister]);

  const fillFromSaved = (a: AddressDTO) => {
    for (const k of ['fullName', 'phone', 'line1', 'line2', 'city', 'state', 'landmark'] as const) {
      setValue(`address.${k}`, (a[k] ?? '') as never, { shouldValidate: false });
    }
  };

  if (digitalOnly) {
    return (
      <Card className="space-y-4 p-5 sm:p-6">
        <h2 className="text-lg font-semibold">Delivery</h2>
        <Alert variant="info" title="Digital delivery">Your cart only contains digital products. They are delivered to your account and email after your payment is verified — no shipping needed.</Alert>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onBack}><ChevronLeft /> Back</Button>
          <Button onClick={() => onNext({ deliveryMethod: 'DIGITAL' })}>Review order</Button>
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-5 sm:p-6">
      <h2 className="text-lg font-semibold">Delivery method</h2>
      <form onSubmit={handleSubmit(onNext)} noValidate className="mt-4 space-y-5">
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="sr-only">Delivery method</legend>
          <label className={cn('flex cursor-pointer gap-3 rounded-lg border p-4', method === 'DELIVERY' && 'border-primary ring-1 ring-primary')}>
            <input type="radio" value="DELIVERY" {...register('deliveryMethod')} className="mt-1 accent-[var(--primary)]" />
            <span><span className="flex items-center gap-2 font-medium"><Truck className="size-4" /> Delivery</span><span className="text-xs text-muted-foreground">To your address in Nigeria</span></span>
          </label>
          <label className={cn('flex cursor-pointer gap-3 rounded-lg border p-4', method === 'PICKUP' && 'border-primary ring-1 ring-primary', !options.pickupLocations.length && 'cursor-not-allowed opacity-50')}>
            <input type="radio" value="PICKUP" disabled={!options.pickupLocations.length} {...register('deliveryMethod')} className="mt-1 accent-[var(--primary)]" />
            <span><span className="flex items-center gap-2 font-medium"><Store className="size-4" /> Pickup</span><span className="text-xs text-muted-foreground">{options.pickupLocations.length ? 'Collect from our pickup point' : 'Not available yet'}</span></span>
          </label>
        </fieldset>

        {method === 'DELIVERY' && (
          <div className="space-y-4">
            {options.deliveryStates.length > 0 ? (
              <p className="text-xs text-muted-foreground">We currently deliver to: {options.deliveryStates.join(', ')}.</p>
            ) : (
              <Alert variant="info">Delivery rates haven’t been set up yet, so delivery can’t be quoted. Please choose pickup if available.</Alert>
            )}
            {addresses.data && addresses.data.length > 0 && (
              <div>
                <p className="mb-2 text-sm font-medium">Use a saved address</p>
                <div className="flex flex-wrap gap-2">
                  {addresses.data.map((a) => (
                    <button key={a.id} type="button" onClick={() => fillFromSaved(a)} className="rounded-lg border px-3 py-2 text-left text-xs hover:border-primary">
                      <span className="flex items-center gap-1 font-semibold"><MapPin className="size-3" /> {a.label || a.fullName}{a.isDefault && ' · Default'}</span>
                      <span className="text-muted-foreground">{a.line1}, {a.city}, {a.state}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <AddressFields register={register} errors={errors.address as never} prefix="address" />
            {me && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" {...register('saveAddress')} className="size-4 accent-[var(--primary)]" /> Save this address to my account
              </label>
            )}
          </div>
        )}

        {method === 'PICKUP' && (
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium">Pickup location</legend>
            {options.pickupLocations.map((p) => (
              <label key={p.id} className="flex cursor-pointer gap-3 rounded-lg border p-3 text-sm has-[:checked]:border-primary">
                <input type="radio" value={p.id} {...register('pickupLocationId')} className="mt-1 accent-[var(--primary)]" />
                <span>
                  <span className="font-medium">{p.name}</span>
                  <span className="block text-muted-foreground">{p.address}, {p.city}, {p.state}</span>
                  {p.openingHours && <span className="block text-xs text-muted-foreground">{p.openingHours}</span>}
                </span>
              </label>
            ))}
            {errors.pickupLocationId && <p role="alert" className="text-sm text-destructive">{errors.pickupLocationId.message}</p>}
          </fieldset>
        )}

        <Field id="instructions" label="Delivery instructions (optional)" error={errors.deliveryInstructions?.message}>
          {(a) => <textarea {...a} rows={2} maxLength={500} className="w-full rounded-md border border-input bg-background p-3 text-sm" {...register('deliveryInstructions')} />}
        </Field>

        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={onBack}><ChevronLeft /> Back</Button>
          <Button type="submit" size="lg">Review order</Button>
        </div>
      </form>
    </Card>
  );
}

function ReviewStep({ quote, draft, onBack, onEdit, onNext }: { quote: QuoteDTO; draft: Draft; onBack: () => void; onEdit: (s: Step) => void; onNext: () => void }) {
  const ok = quote.problems.length === 0;
  return (
    <Card className="space-y-5 p-5 sm:p-6">
      <h2 className="text-lg font-semibold">Review your order</h2>
      {quote.problems.map((p, i) => <Alert key={i} variant="error">{p}</Alert>)}
      <div className="grid gap-4 text-sm sm:grid-cols-2">
        <div className="rounded-lg border p-3">
          <div className="mb-1 flex items-center justify-between"><span className="font-semibold">Contact</span><button type="button" onClick={() => onEdit(0)} className="text-xs font-medium text-primary hover:underline">Edit</button></div>
          <p>{draft.contact?.fullName}</p>
          <p className="text-muted-foreground">{draft.contact?.email} · {draft.contact?.phone}</p>
        </div>
        <div className="rounded-lg border p-3">
          <div className="mb-1 flex items-center justify-between"><span className="font-semibold">{quote.shipping.method === 'PICKUP' ? 'Pickup' : 'Delivery'}</span><button type="button" onClick={() => onEdit(1)} className="text-xs font-medium text-primary hover:underline">Edit</button></div>
          <p>{quote.shipping.label}</p>
          {quote.shipping.method === 'DELIVERY' && draft.address && (
            <p className="text-muted-foreground">{draft.address.line1}{draft.address.line2 ? `, ${draft.address.line2}` : ''}, {draft.address.city}, {draft.address.state}</p>
          )}
          {quote.shipping.details && <p className="text-xs text-muted-foreground">{quote.shipping.details}</p>}
          {quote.shipping.etaDays && <p className="text-xs text-muted-foreground">Estimated {quote.shipping.etaDays.min}–{quote.shipping.etaDays.max} working days</p>}
        </div>
      </div>
      <ul className="divide-y rounded-lg border">
        {quote.cart.lines.map((l) => (
          <li key={l.id} className="flex items-center gap-3 p-3 text-sm">
            <div className="w-12 shrink-0 overflow-hidden rounded border"><ProductImage image={l.image} categorySlug={l.categorySlug} title={l.title} sizes="48px" /></div>
            <div className="min-w-0 flex-1">
              <p className="line-clamp-1 font-medium">{l.title}</p>
              <p className="text-xs text-muted-foreground">{l.variantName ? `${l.variantName} · ` : ''}Qty {l.quantity}</p>
            </div>
            <p className="font-medium">{formatNaira(l.lineTotal)}</p>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Button variant="ghost" onClick={onBack}><ChevronLeft /> Back</Button>
        <Button size="lg" disabled={!ok} onClick={onNext}>Continue to payment</Button>
      </div>
    </Card>
  );
}

function PaymentStep({ options, draft, total, onBack, onPlaced }: { options: CheckoutOptionsDTO; draft: Draft; total: string; onBack: () => void; onPlaced: () => void }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const paystack = options.payment.paystack !== 'unconfigured';
  const bank = options.payment.bankTransfer;
  const [method, setMethod] = useState<PaymentMethodKey | null>(paystack ? 'PAYSTACK' : bank ? 'BANK_TRANSFER' : null);
  const [error, setError] = useState<string | null>(null);
  const place = useMutation({
    mutationFn: (paymentMethod: PaymentMethodKey) =>
      api<PlaceOrderResult>('/checkout/place', {
        method: 'POST',
        body: {
          contact: draft.contact!,
          deliveryMethod: draft.deliveryMethod ?? 'DELIVERY',
          address: draft.deliveryMethod === 'DELIVERY' ? draft.address : undefined,
          pickupLocationId: draft.deliveryMethod === 'PICKUP' ? draft.pickupLocationId : undefined,
          deliveryInstructions: draft.deliveryInstructions,
          paymentMethod,
        },
      }),
  });

  const submit = async () => {
    if (!method) return;
    setError(null);
    try {
      const r = await place.mutateAsync(method);
      if (r.authorizationUrl) {
        // Leaving for Paystack; the cart is refetched when the customer comes back.
        onPlaced();
        window.location.assign(r.authorizationUrl);
        return;
      }
      navigate(`/order/${r.orderNumber}?t=${r.accessToken}${r.paymentError ? '&payfail=1' : ''}`, { replace: true });
      onPlaced();
      qc.invalidateQueries({ queryKey: ['cart'] });
      qc.invalidateQueries({ queryKey: ['account', 'orders'] });
    } catch (err) {
      setError(err instanceof ApiError && err.fields?.checkout ? err.fields.checkout.join(' ') : err instanceof Error ? err.message : 'Something went wrong.');
    }
  };

  const optionCls = (on: boolean, disabled: boolean) => cn('flex cursor-pointer items-start gap-3 rounded-lg border p-4', on && 'border-primary ring-1 ring-primary', disabled && 'cursor-not-allowed opacity-50');
  return (
    <Card className="space-y-4 p-5 sm:p-6">
      <h2 className="text-lg font-semibold">Payment</h2>
      {error && <Alert variant="error">{error}</Alert>}
      {!paystack && !bank ? (
        <Alert variant="info" title="Payment isn’t set up yet">The store hasn’t switched on a payment method yet, so orders can’t be placed right now. Your cart is saved — please check back soon or contact us.</Alert>
      ) : (
        <fieldset className="space-y-2">
          <legend className="sr-only">Payment method</legend>
          <label className={optionCls(method === 'PAYSTACK', !paystack)}>
            <input type="radio" name="pay" value="PAYSTACK" disabled={!paystack} checked={method === 'PAYSTACK'} onChange={() => setMethod('PAYSTACK')} className="mt-1 accent-[var(--primary)]" />
            <CreditCard className="mt-0.5 size-5 text-primary" />
            <span className="flex-1">
              <span className="block font-medium">Card, bank or USSD (Paystack)</span>
              <span className="text-xs text-muted-foreground">{paystack ? 'You’ll pay securely on Paystack and come straight back here.' : 'Not available yet'}</span>
              {options.payment.paystack === 'test' && <span className="mt-1 block text-xs font-semibold text-amber-700 dark:text-amber-400">Test mode — no real money is taken.</span>}
            </span>
          </label>
          <label className={optionCls(method === 'BANK_TRANSFER', !bank)}>
            <input type="radio" name="pay" value="BANK_TRANSFER" disabled={!bank} checked={method === 'BANK_TRANSFER'} onChange={() => setMethod('BANK_TRANSFER')} className="mt-1 accent-[var(--primary)]" />
            <Landmark className="mt-0.5 size-5 text-primary" />
            <span className="flex-1">
              <span className="block font-medium">Bank transfer</span>
              <span className="text-xs text-muted-foreground">{bank ? 'We’ll show our account details next. Your order is confirmed once our team verifies the transfer.' : 'Not available yet'}</span>
            </span>
          </label>
        </fieldset>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" onClick={onBack}><ChevronLeft /> Back to review</Button>
        <Button size="lg" disabled={!method} loading={place.isPending} onClick={submit}>
          <Lock /> {method === 'BANK_TRANSFER' ? `Place order · ${formatNaira(total)}` : `Pay ${formatNaira(total)}`}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">Prices, stock and delivery are checked again when you place the order.</p>
    </Card>
  );
}

export default function Checkout() {
  useDocumentMeta({ title: 'Checkout', noindex: true });
  const { data: cart, isPending } = useCart();
  const { data: me } = useMe();
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Draft>(readDraft);
  const [step, setStep] = useState<Step>(() => (readDraft().contact ? 1 : 0));
  const [formError, setFormError] = useState<string | null>(null);
  // Set once an order is placed, so the emptied cart doesn't redirect to /cart mid-navigation.
  const [placed, setPlaced] = useState(false);
  const options = useQuery({ queryKey: ['checkout', 'options'], queryFn: () => api<CheckoutOptionsDTO>('/checkout/options') });
  const quote = useMutation({
    mutationFn: (body: CheckoutQuoteInput) => api<QuoteDTO>('/checkout/quote', { method: 'POST', body }),
    onSuccess: (q) => qc.setQueryData(['cart'], q.cart),
  });
  const saveAddress = useMutation({
    mutationFn: (a: AddressFormValues) => api('/account/addresses', { method: 'POST', body: a }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['account', 'addresses'] }),
  });

  const update = (d: Partial<Draft>) => {
    const next = { ...draft, ...d };
    setDraft(next);
    writeDraft(next);
    return next;
  };
  const go = (s: Step) => {
    setStep(s);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const requestQuote = async (d: Draft) => {
    setFormError(null);
    try {
      await quote.mutateAsync({
        contact: d.contact!,
        deliveryMethod: d.deliveryMethod ?? 'DELIVERY',
        address: d.deliveryMethod === 'DELIVERY' ? (d.address as CheckoutQuoteInput['address']) : undefined,
        pickupLocationId: d.deliveryMethod === 'PICKUP' ? d.pickupLocationId : undefined,
        deliveryInstructions: d.deliveryInstructions,
      });
      go(2);
    } catch (err) {
      setFormError(applyServerErrors(err, () => undefined));
    }
  };

  if (isPending || options.isPending) return <div className="mx-auto max-w-5xl px-4 py-10"><Skeleton className="h-96" /></div>;
  if (placed) return <div className="mx-auto max-w-5xl px-4 py-10"><p role="status" className="mb-3 text-sm text-muted-foreground">Opening your order…</p><Skeleton className="h-96" /></div>;
  if (!cart || cart.lines.length === 0) return <Navigate to="/cart" replace />;
  const digitalOnly = !cart.hasPhysical;
  const totals = quote.data && step >= 2 ? quote.data.totals : cart.totals;

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="flex items-center gap-2 text-2xl font-bold text-navy dark:text-white"><Lock className="size-5 text-success" /> Checkout</h1>
        <Stepper step={step} />
      </div>
      {formError && <Alert variant="error" className="mb-4">{formError}</Alert>}
      {!cart.canCheckout && (
        <Alert variant="error" className="mb-4" title="Some items need attention">
          Please <Link to="/cart" className="font-semibold underline">review your cart</Link> before continuing.
        </Alert>
      )}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div>
          {step === 0 && <ContactStep draft={draft} onNext={(contact) => { update({ contact }); go(1); }} />}
          {step === 1 && options.data && (
            <DeliveryStep
              draft={draft}
              options={options.data}
              digitalOnly={digitalOnly}
              onBack={() => go(0)}
              onNext={async (d) => {
                const next = update({
                  deliveryMethod: d.deliveryMethod,
                  address: d.address as AddressFormValues | undefined,
                  pickupLocationId: d.pickupLocationId,
                  deliveryInstructions: d.deliveryInstructions,
                  saveAddress: d.saveAddress,
                });
                if (me && d.saveAddress && d.address) saveAddress.mutate(d.address as AddressFormValues);
                await requestQuote(next);
              }}
            />
          )}
          {step === 2 && quote.data && <ReviewStep quote={quote.data} draft={draft} onBack={() => go(1)} onEdit={go} onNext={() => go(3)} />}
          {step === 2 && !quote.data && (
            <Card className="p-6">
              <p className="mb-3 text-sm">Let’s refresh your order details.</p>
              <Button onClick={() => requestQuote(draft)} loading={quote.isPending}>Recalculate</Button>
            </Card>
          )}
          {step === 3 && options.data && quote.data && (
            <PaymentStep options={options.data} draft={draft} total={quote.data.totals.total} onBack={() => go(2)} onPlaced={() => { setPlaced(true); try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ } }} />
          )}
          {step === 3 && !quote.data && (
            <Card className="p-6"><Button onClick={() => requestQuote(draft)} loading={quote.isPending}>Recalculate</Button></Card>
          )}
          {quote.isPending && <p role="status" className="mt-3 text-sm text-muted-foreground">Checking prices, stock and delivery…</p>}
        </div>
        <aside className="lg:sticky lg:top-36 lg:self-start" aria-label="Order summary">
          <Card className="space-y-4 p-5">
            <h2 className="flex items-center gap-2 font-semibold"><Package className="size-4" /> {cart.itemCount} {cart.itemCount === 1 ? 'item' : 'items'}</h2>
            <TotalsTable totals={totals} coupon={cart.coupon} promotions={cart.promotions} couponDiscount={cart.couponDiscount} shippingLabel={quote.data?.shipping.method === 'PICKUP' ? 'Pickup' : 'Delivery'} />
            <Link to="/cart" className="block text-center text-sm font-medium text-primary hover:underline">Edit cart</Link>
          </Card>
        </aside>
      </div>
    </div>
  );
}
