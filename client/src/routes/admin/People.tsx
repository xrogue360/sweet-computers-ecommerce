import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Copy, UserPlus, Users } from 'lucide-react';
import { ConfirmDialog, Pager, PageHeader, SearchInput, Table, Td, Th, selectCls } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/input';
import { Alert, Badge, Card, EmptyState, Skeleton } from '@/components/ui/misc';
import { hasPermission, useMe } from '@/hooks/useAuth';
import { cn } from '@/lib/utils';
import { api, ApiError } from '@/lib/api';
import { formatNaira } from '@/lib/utils';

const date = (d: string | null) => (d ? new Date(d).toLocaleDateString('en-NG', { dateStyle: 'medium' }) : '—');

interface CustomerRow {
  id: string; email: string; firstName: string; lastName: string; phone: string | null; isActive: boolean;
  emailVerifiedAt: string | null; createdAt: string; lastLoginAt: string | null; orderCount: number; totalSpent: string;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function CustomerDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'customer', id], queryFn: () => api<{ customer: any }>(`/admin/customers/${id}`).then((r) => r.customer) });
  const [confirm, setConfirm] = useState(false);
  const toggle = useMutation({
    mutationFn: (isActive: boolean) => api(`/admin/customers/${id}`, { method: 'PATCH', body: { isActive } }),
    onSuccess: (_d, isActive) => {
      toast.success(isActive ? 'Account enabled' : 'Account disabled and signed out');
      qc.invalidateQueries({ queryKey: ['admin', 'customer', id] });
      qc.invalidateQueries({ queryKey: ['admin', 'customers'] });
      setConfirm(false);
    },
    onError: (e) => toast.error(e.message),
  });
  const verify = useMutation({
    mutationFn: () => api(`/admin/customers/${id}`, { method: 'PATCH', body: { emailVerified: true } }),
    onSuccess: () => {
      toast.success('Email marked as verified — they can now sign in');
      qc.invalidateQueries({ queryKey: ['admin', 'customer', id] });
      qc.invalidateQueries({ queryKey: ['admin', 'customers'] });
    },
    onError: (e) => toast.error(e.message),
  });
  const c = q.data;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Customer details">
        {!c ? <Skeleton className="h-60" /> : (
          <div className="space-y-4 text-sm">
            <div>
              <h2 className="text-lg font-semibold">{c.firstName} {c.lastName}</h2>
              <p className="text-muted-foreground">{c.email}{c.phone ? ` · ${c.phone}` : ''}</p>
              <div className="mt-2 flex flex-wrap gap-1">
                <Badge variant={c.isActive ? 'success' : 'muted'}>{c.isActive ? 'Active' : 'Disabled'}</Badge>
                <Badge variant={c.emailVerifiedAt ? 'success' : 'warning'}>{c.emailVerifiedAt ? 'Email verified' : 'Email not verified'}</Badge>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">Joined {date(c.createdAt)} · last sign-in {date(c.lastLoginAt)} · {c._count.wishlistItems} wishlist items · {c._count.reviews} reviews · {c._count.supportTickets} support tickets</p>
            </div>
            <div>
              <h3 className="mb-1 font-semibold">Addresses</h3>
              {c.addresses.length ? c.addresses.map((a: any) => <p key={a.id} className="text-muted-foreground">{a.isDefault ? '★ ' : ''}{a.fullName}, {a.line1}, {a.city}, {a.state} · {a.phone}</p>) : <p className="text-muted-foreground">None saved.</p>}
            </div>
            <div>
              <h3 className="mb-1 font-semibold">Recent orders</h3>
              {c.orders.length ? (
                <ul className="space-y-1">{c.orders.map((o: any) => <li key={o.id} className="flex justify-between"><span>{o.orderNumber} · {o.status}</span><span>{formatNaira(o.grandTotal)}</span></li>)}</ul>
              ) : <p className="text-muted-foreground">No orders yet.</p>}
            </div>
            {hasPermission(me, 'customers.write') && !c.emailVerifiedAt && (
              <div className="rounded-lg border border-dashed p-3">
                <p className="mb-2 text-xs text-muted-foreground">This customer can’t sign in until their email is verified. Only mark it verified if you’ve confirmed the address is theirs (for example by phone).</p>
                <Button size="sm" variant="outline" loading={verify.isPending} onClick={() => verify.mutate()}>Mark email as verified</Button>
              </div>
            )}
            {hasPermission(me, 'customers.write') && (
              <Button variant={c.isActive ? 'outline' : 'default'} className={c.isActive ? 'text-destructive' : ''} onClick={() => (c.isActive ? setConfirm(true) : toggle.mutate(true))} loading={toggle.isPending}>
                {c.isActive ? 'Disable account' : 'Enable account'}
              </Button>
            )}
            <ConfirmDialog
              open={confirm}
              onOpenChange={setConfirm}
              title="Disable this customer?"
              body="They will be signed out everywhere and won’t be able to sign in until re-enabled. Their orders and data are kept."
              confirmLabel="Disable account"
              destructive
              loading={toggle.isPending}
              onConfirm={() => toggle.mutate(false)}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export function Customers() {
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState<string | null>(null);
  const qs = new URLSearchParams(params);
  const q = useQuery({
    queryKey: ['admin', 'customers', qs.toString()],
    queryFn: () => api<{ customers: CustomerRow[]; total: number; page: number; pageCount: number }>(`/admin/customers?${qs}`),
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
      <PageHeader title="Customers" />
      <div className="mb-4 flex flex-wrap gap-2">
        <SearchInput value={params.get('q') ?? ''} onChange={(v) => set('q', v)} placeholder="Search name, email or phone" />
        <select aria-label="Status" className={cn(selectCls, 'h-10 w-auto')} value={params.get('status') ?? 'all'} onChange={(e) => set('status', e.target.value === 'all' ? null : e.target.value)}>
          <option value="all">All</option><option value="active">Active</option><option value="disabled">Disabled</option>
        </select>
      </div>
      {q.isPending ? <Skeleton className="h-96" /> : q.isError ? <Alert variant="error">{q.error.message}</Alert> : q.data.customers.length === 0 ? (
        <EmptyState icon={Users} title="No customers found" />
      ) : (
        <>
          <Table caption="Customers" minWidth={760}>
            <thead><tr><Th>Customer</Th><Th>Phone</Th><Th className="text-right">Orders</Th><Th className="text-right">Spent</Th><Th>Joined</Th><Th>Status</Th></tr></thead>
            <tbody>
              {q.data.customers.map((c) => (
                <tr key={c.id} className="hover:bg-muted/30">
                  <Td><button type="button" className="text-left font-medium hover:text-primary" onClick={() => setOpen(c.id)}>{c.firstName} {c.lastName}</button><span className="block text-xs text-muted-foreground">{c.email}</span></Td>
                  <Td>{c.phone ?? '—'}</Td>
                  <Td className="text-right tabular-nums">{c.orderCount}</Td>
                  <Td className="text-right tabular-nums">{formatNaira(c.totalSpent)}</Td>
                  <Td>{date(c.createdAt)}</Td>
                  <Td><Badge variant={c.isActive ? 'success' : 'muted'}>{c.isActive ? 'Active' : 'Disabled'}</Badge></Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Pager page={q.data.page} pageCount={q.data.pageCount} total={q.data.total} onPage={(p) => set('page', String(p))} />
        </>
      )}
      {open && <CustomerDetail id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

interface StaffRow { id: string; email: string; firstName: string; lastName: string; isActive: boolean; lastLoginAt: string | null; role: { key: string; name: string } | null }
interface StaffResp { staff: StaffRow[]; roles: { key: string; name: string; description: string }[] }

export function Staff() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'staff'], queryFn: () => api<StaffResp>('/admin/staff') });
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ email: '', firstName: '', lastName: '', roleKey: 'customer_support' });
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [invite, setInvite] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: () => api<{ inviteUrl?: string; promotedExistingAccount: boolean; emailStatus?: string }>('/admin/staff', { method: 'POST', body: form }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['admin', 'staff'] });
      setAdding(false);
      setForm({ email: '', firstName: '', lastName: '', roleKey: 'customer_support' });
      if (r.inviteUrl) setInvite(r.inviteUrl);
      else toast.success(r.promotedExistingAccount ? 'Existing account given staff access' : 'Invitation emailed');
    },
    onError: (e) => setErrors(e instanceof ApiError && e.fields ? e.fields : { _: [e.message] }),
  });
  const update = useMutation({
    mutationFn: ({ id, ...body }: { id: string; roleKey?: string | null; isActive?: boolean }) => api(`/admin/staff/${id}`, { method: 'PATCH', body }),
    onSuccess: () => { toast.success('Staff member updated'); qc.invalidateQueries({ queryKey: ['admin', 'staff'] }); },
    onError: (e) => toast.error(e.message),
  });

  return (
    <div>
      <PageHeader title="Staff" description="Changes take effect immediately — the person is signed out so their new access applies." actions={<Button size="sm" onClick={() => { setErrors({}); setAdding(true); }}><UserPlus /> Add staff</Button>} />
      {q.isPending ? <Skeleton className="h-64" /> : q.isError ? <Alert variant="error">{q.error.message}</Alert> : (
        <Table caption="Staff" minWidth={720}>
          <thead><tr><Th>Name</Th><Th>Role</Th><Th>Last sign-in</Th><Th>Status</Th><Th className="text-right">Actions</Th></tr></thead>
          <tbody>
            {q.data.staff.map((s) => {
              const self = s.id === me?.id;
              return (
                <tr key={s.id}>
                  <Td><span className="font-medium">{s.firstName} {s.lastName}</span>{self && <Badge className="ml-2">You</Badge>}<span className="block text-xs text-muted-foreground">{s.email}</span></Td>
                  <Td>
                    <select aria-label={`Role for ${s.email}`} className={cn(selectCls, 'h-9 w-auto')} disabled={self || update.isPending} value={s.role?.key ?? ''} onChange={(e) => update.mutate({ id: s.id, roleKey: e.target.value || null })}>
                      {q.data.roles.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
                      <option value="">Remove staff access</option>
                    </select>
                  </Td>
                  <Td>{date(s.lastLoginAt)}</Td>
                  <Td><Badge variant={s.isActive ? 'success' : 'muted'}>{s.isActive ? 'Active' : 'Disabled'}</Badge></Td>
                  <Td className="text-right">
                    {!self && <Button variant="ghost" size="sm" onClick={() => update.mutate({ id: s.id, isActive: !s.isActive })}>{s.isActive ? 'Disable' : 'Enable'}</Button>}
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
      {q.data && (
        <Card className="mt-4 p-4 text-sm">
          <h2 className="mb-2 font-semibold">Roles</h2>
          <ul className="grid gap-2 sm:grid-cols-2">{q.data.roles.map((r) => <li key={r.key}><strong>{r.name}</strong> — <span className="text-muted-foreground">{r.description}</span></li>)}</ul>
        </Card>
      )}
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent title="Add staff member" className="max-w-md">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); setErrors({}); add.mutate(); }} noValidate>
            <h2 className="text-lg font-semibold">Add staff member</h2>
            <p className="text-sm text-muted-foreground">They’ll get an email to set their own password. If the email already has a customer account, it is given staff access.</p>
            {errors._ && <Alert variant="error">{errors._[0]}</Alert>}
            <Field id="s-email" label="Email" error={errors.email?.[0]}>{(a) => <Input {...a} type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />}</Field>
            <div className="grid grid-cols-2 gap-3">
              <Field id="s-first" label="First name" error={errors.firstName?.[0]}>{(a) => <Input {...a} value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} />}</Field>
              <Field id="s-last" label="Last name" error={errors.lastName?.[0]}>{(a) => <Input {...a} value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />}</Field>
            </div>
            <Field id="s-role" label="Role">{(a) => <select {...a} className={selectCls} value={form.roleKey} onChange={(e) => setForm({ ...form, roleKey: e.target.value })}>{q.data?.roles.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}</select>}</Field>
            <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button><Button type="submit" loading={add.isPending}>Add</Button></div>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(invite)} onOpenChange={(o) => !o && setInvite(null)}>
        <DialogContent title="Share the invitation link" className="max-w-lg">
          <h2 className="text-lg font-semibold">Share this set-password link</h2>
          <Alert variant="info" className="mt-2">Email isn’t configured, so the invitation couldn’t be sent. Share this link privately with the new staff member — it works once and expires in 72 hours. It won’t be shown again.</Alert>
          <div className="mt-3 flex gap-2">
            <Input readOnly value={invite ?? ''} aria-label="Invitation link" onFocus={(e) => e.target.select()} />
            <Button type="button" variant="outline" onClick={() => invite && navigator.clipboard.writeText(invite).then(() => toast.success('Link copied'))}><Copy /> Copy</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
