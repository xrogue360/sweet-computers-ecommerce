import { useState } from 'react';
import { Link } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Heart, MapPin, Package, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { addressSchema, type AddressDTO, type AddressInput } from '@shared/cart';
import type { ProductCardDTO } from '@shared/catalog';
import { ORDER_STATUS_LABEL, PAYMENT_STATUS_LABEL, type OrderStatusKey, type PaymentStatusKey } from '@shared/orders';
import { AddressFields } from '@/components/checkout/AddressFields';
import { ProductGrid } from '@/components/product/ProductCard';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Alert, Badge, Card, EmptyState, Skeleton } from '@/components/ui/misc';
import { api } from '@/lib/api';
import { applyServerErrors } from '@/lib/forms';
import { formatNaira } from '@/lib/utils';

/** Badge colour for an order row. */
function statusVariant(o: { status: string; paymentStatus: string }): 'success' | 'warning' | 'muted' | 'default' {
  if (o.status === 'CANCELLED' || o.status === 'REFUNDED') return 'muted';
  if (o.status === 'DELIVERED') return 'success';
  return o.paymentStatus === 'PAID' ? 'default' : 'warning';
}

interface OrderRow {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  grandTotal: string;
  placedAt: string;
  itemCount: number;
}

export function AccountOrders() {
  const q = useQuery({ queryKey: ['account', 'orders'], queryFn: () => api<{ orders: OrderRow[] }>('/account/orders').then((r) => r.orders) });
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Orders</h1>
      {q.isPending ? (
        <Skeleton className="h-40" />
      ) : q.isError ? (
        <Alert variant="error">{q.error.message}</Alert>
      ) : q.data.length === 0 ? (
        <EmptyState icon={Package} title="No orders yet">
          When you place an order it will appear here, with its status and tracking.
          <span className="mt-4 block"><Button asChild><Link to="/shop">Start shopping</Link></Button></span>
        </EmptyState>
      ) : (
        <ul className="space-y-3">
          {q.data.map((o) => (
            <li key={o.id}>
              <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <Link to={`/order/${o.orderNumber}`} className="font-semibold hover:text-primary">Order {o.orderNumber}</Link>
                  <p className="text-sm text-muted-foreground">
                    {new Date(o.placedAt).toLocaleDateString('en-NG', { dateStyle: 'medium' })} · {o.itemCount} {o.itemCount === 1 ? 'item' : 'items'}
                  </p>
                </div>
                <span className="flex gap-1.5"><Badge variant={statusVariant(o)}>{ORDER_STATUS_LABEL[o.status as OrderStatusKey] ?? o.status}</Badge>{o.paymentStatus !== 'PAID' && o.status !== 'CANCELLED' && <Badge variant="muted">{PAYMENT_STATUS_LABEL[o.paymentStatus as PaymentStatusKey]}</Badge>}</span>
                <p className="font-semibold">{formatNaira(o.grandTotal)}</p>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function AccountWishlist() {
  const q = useQuery({
    queryKey: ['account', 'wishlist'],
    queryFn: () => api<{ products: ProductCardDTO[] }>('/account/wishlist').then((r) => r.products),
  });
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Wishlist</h1>
      {q.isPending ? (
        <ProductGrid loading skeletons={3} className="md:grid-cols-2 xl:grid-cols-3" />
      ) : q.isError ? (
        <Alert variant="error">{q.error.message}</Alert>
      ) : q.data.length === 0 ? (
        <EmptyState icon={Heart} title="Your wishlist is empty">
          Tap the heart on any product to save it here for later.
        </EmptyState>
      ) : (
        <ProductGrid products={q.data} className="md:grid-cols-2 xl:grid-cols-3" />
      )}
    </div>
  );
}

type AddressForm = AddressInput;

function AddressEditor({ initial, onDone }: { initial?: AddressDTO; onDone: () => void }) {
  const qc = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: (v: AddressForm) =>
      initial ? api(`/account/addresses/${initial.id}`, { method: 'PUT', body: v }) : api('/account/addresses', { method: 'POST', body: v }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['account', 'addresses'] }),
  });
  const { register, handleSubmit, setError, formState: { errors } } = useForm<AddressForm>({
    resolver: zodResolver(addressSchema),
    defaultValues: initial
      ? { ...initial, label: initial.label ?? '', line2: initial.line2 ?? '', landmark: initial.landmark ?? '', state: initial.state as AddressForm['state'] }
      : { isDefault: false },
  });
  const onSubmit = handleSubmit(async (v) => {
    setFormError(null);
    try {
      await m.mutateAsync(v);
      toast.success(initial ? 'Address updated' : 'Address saved');
      onDone();
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });
  return (
    <Card className="p-5">
      <h2 className="mb-4 font-semibold">{initial ? 'Edit address' : 'New address'}</h2>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        {formError && <Alert variant="error">{formError}</Alert>}
        <Field id="addr-label" label="Label (optional)" hint="e.g. Home, Office" error={errors.label?.message}>
          {(a) => <Input {...a} {...register('label')} />}
        </Field>
        <AddressFields register={register} errors={errors as never} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" {...register('isDefault')} className="size-4 accent-[var(--primary)]" /> Use as my default address
        </label>
        <div className="flex gap-2">
          <Button type="submit" loading={m.isPending}>Save address</Button>
          <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>
        </div>
      </form>
    </Card>
  );
}

export function AccountAddresses() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<AddressDTO | 'new' | null>(null);
  const q = useQuery({ queryKey: ['account', 'addresses'], queryFn: () => api<{ addresses: AddressDTO[] }>('/account/addresses').then((r) => r.addresses) });
  const del = useMutation({
    mutationFn: (id: string) => api(`/account/addresses/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['account', 'addresses'] });
      toast.success('Address removed');
    },
  });
  const makeDefault = useMutation({
    mutationFn: (a: AddressDTO) =>
      api(`/account/addresses/${a.id}`, {
        method: 'PUT',
        body: { ...a, label: a.label ?? '', line2: a.line2 ?? '', landmark: a.landmark ?? '', isDefault: true },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['account', 'addresses'] }),
  });

  if (editing) return <AddressEditor initial={editing === 'new' ? undefined : editing} onDone={() => setEditing(null)} />;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold">Addresses</h1>
        <Button size="sm" onClick={() => setEditing('new')}><Plus /> Add address</Button>
      </div>
      {q.isPending ? (
        <Skeleton className="h-32" />
      ) : q.isError ? (
        <Alert variant="error">{q.error.message}</Alert>
      ) : q.data.length === 0 ? (
        <EmptyState icon={MapPin} title="No saved addresses">Save an address to check out faster next time.</EmptyState>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {q.data.map((a) => (
            <li key={a.id}>
              <Card className="flex h-full flex-col gap-2 p-4 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold">{a.label || a.fullName}</p>
                  {a.isDefault && <Badge variant="success">Default</Badge>}
                </div>
                <p>{a.fullName} · {a.phone}</p>
                <p className="text-muted-foreground">
                  {a.line1}{a.line2 ? `, ${a.line2}` : ''}, {a.city}, {a.state}
                  {a.landmark && <span className="block">Near {a.landmark}</span>}
                </p>
                <div className="mt-auto flex flex-wrap gap-1 pt-2">
                  <Button size="sm" variant="ghost" onClick={() => setEditing(a)}><Pencil /> Edit</Button>
                  {!a.isDefault && <Button size="sm" variant="ghost" onClick={() => makeDefault.mutate(a)}><Star /> Make default</Button>}
                  <Button size="sm" variant="ghost" onClick={() => del.mutate(a.id)} aria-label={`Delete address ${a.label || a.line1}`}><Trash2 /> Delete</Button>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
