import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CheckCircle2, MapPin, Pencil, Plus, Trash2, Truck, XCircle } from 'lucide-react';
import { NIGERIAN_STATES } from '@shared/cart';
import type { StoreSettings } from '@shared/settings';
import { ConfirmDialog, PageHeader, Switch, Table, Td, Th, selectCls, textareaCls } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/input';
import { Alert, Badge, Card, EmptyState, Skeleton } from '@/components/ui/misc';
import { cn } from '@/lib/utils';
import { api, ApiError } from '@/lib/api';
import { formatNaira } from '@/lib/utils';
import { ImageField } from '@/components/admin/ImageUpload';

interface SettingsResp {
  settings: StoreSettings;
  integrations: { smtp: boolean; emailProvider: 'resend' | 'smtp' | null; adminAlertEmail: boolean; paystack: string; cloudinary: boolean };
}

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <Card className="space-y-4 p-5">
      <div><h2 className="font-semibold">{title}</h2>{description && <p className="text-xs text-muted-foreground">{description}</p>}</div>
      {children}
    </Card>
  );
}

function Status({ ok, label, detail }: { ok: boolean; label: string; detail: string }) {
  return (
    <li className="flex items-start gap-2">
      {ok ? <CheckCircle2 className="mt-0.5 size-4 text-success" /> : <XCircle className="mt-0.5 size-4 text-muted-foreground" />}
      <span><strong>{label}</strong> — <span className="text-muted-foreground">{detail}</span></span>
    </li>
  );
}

export function Settings() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'settings'], queryFn: () => api<SettingsResp>('/admin/settings') });
  const [s, setS] = useState<StoreSettings | null>(null);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  useEffect(() => {
    if (q.data) setS(q.data.settings);
  }, [q.data]);
  const save = useMutation({
    mutationFn: (body: Partial<StoreSettings>) => api('/admin/settings', { method: 'PUT', body }),
    onSuccess: () => {
      toast.success('Settings saved');
      setErrors({});
      qc.invalidateQueries({ queryKey: ['admin', 'settings'] });
      qc.invalidateQueries({ queryKey: ['public', 'settings'] });
    },
    onError: (e) => {
      setErrors(e instanceof ApiError && e.fields ? e.fields : {});
      toast.error(e.message);
    },
  });
  if (q.isPending || !s) return <Skeleton className="h-[600px]" />;
  if (q.isError) return <Alert variant="error">{q.error.message}</Alert>;
  const i = q.data.integrations;
  const up = <K extends keyof StoreSettings>(k: K, v: StoreSettings[K]) => setS({ ...s, [k]: v });
  const e = (k: string) => errors[k]?.[0];
  const text = (k: keyof StoreSettings, label: string, opts: { hint?: string; area?: boolean } = {}) => (
    <Field id={`set-${k}`} label={label} hint={opts.hint} error={e(k)}>
      {(a) =>
        opts.area ? (
          <textarea {...a} rows={3} className={textareaCls} value={s[k] as string} onChange={(ev) => up(k, ev.target.value as never)} />
        ) : (
          <Input {...a} value={s[k] as string} onChange={(ev) => up(k, ev.target.value as never)} />
        )
      }
    </Field>
  );

  return (
    <form className="space-y-5 pb-20" onSubmit={(ev) => { ev.preventDefault(); save.mutate(s); }} noValidate>
      <PageHeader title="Store settings" description="Everything customers see about your business comes from here — nothing is invented. Leave a field empty to hide it." />
      {Object.keys(errors).length > 0 && (
        <Alert variant="error" title="Please fix these fields"><ul className="list-disc pl-4">{Object.entries(errors).map(([k, v]) => <li key={k}><code>{k}</code>: {v[0]}</li>)}</ul></Alert>
      )}
      <Section title="Integrations" description="Secrets are set in the server environment (cPanel), never here.">
        <ul className="space-y-1.5 text-sm">
          <Status ok={i.smtp} label="Email" detail={i.emailProvider === 'resend' ? 'Sending through Resend.' : i.emailProvider === 'smtp' ? 'Sending through SMTP.' : 'Not configured — emails are logged, not sent, and new customers can’t verify their accounts.'} />
          <Status ok={i.adminAlertEmail} label="Admin alert email" detail={i.adminAlertEmail ? 'Low-stock and order alerts are emailed.' : 'Set ADMIN_ALERT_EMAIL to receive alerts.'} />
          <Status ok={i.paystack !== 'unconfigured'} label="Paystack" detail={i.paystack === 'unconfigured' ? 'Not configured.' : `Configured (${i.paystack} mode).`} />
          <Status ok label="Image uploads" detail={i.cloudinary ? 'Stored in Cloudinary.' : 'Stored on this server (the uploads folder). Include it in backups.'} />
        </ul>
      </Section>
      <Section title="Branding">
        {text('store.name', 'Store name')}
        {text('store.tagline', 'Tagline', { hint: 'Shown in the footer' })}
        <Field id="set-store.logoUrl" label="Logo" hint="Leave empty to use the text logo" error={e('store.logoUrl')}>{(a) => <ImageField inputProps={a} value={s['store.logoUrl']} onChange={(v) => up('store.logoUrl', v)} maxSide={800} />}</Field>
        {text('developer.credit', 'Developer credit', { hint: 'Shown as “Made by …” in the footer' })}
      </Section>
      <Section title="Contact details" description="Shown in the footer and used for WhatsApp/email support links.">
        <div className="grid gap-4 sm:grid-cols-2">
          {text('contact.email', 'Support email')}
          {text('contact.phone', 'Phone')}
          {text('contact.whatsapp', 'WhatsApp number', { hint: 'International format, e.g. +234 803 000 0000' })}
          {text('contact.businessHours', 'Business hours')}
        </div>
        {text('contact.address', 'Address', { area: true })}
      </Section>
      <Section title="Social links">
        <div className="grid gap-4 sm:grid-cols-2">
          {(Object.keys(s['social.links']) as (keyof StoreSettings['social.links'])[]).map((k) => (
            <Field key={k} id={`soc-${k}`} label={k === 'x' ? 'X (Twitter)' : k.charAt(0).toUpperCase() + k.slice(1)} error={e(`social.links.${k}`)}>
              {(a) => <Input {...a} placeholder="https://…" value={s['social.links'][k]} onChange={(ev) => up('social.links', { ...s['social.links'], [k]: ev.target.value })} />}
            </Field>
          ))}
        </div>
      </Section>
      <Section title="Announcement bar">
        <Switch checked={s['store.announcement'].enabled} onChange={(v) => up('store.announcement', { ...s['store.announcement'], enabled: v })} label="Show announcement" />
        <Field id="ann-text" label="Text" error={e('store.announcement.text')}>{(a) => <Input {...a} maxLength={200} value={s['store.announcement'].text} onChange={(ev) => up('store.announcement', { ...s['store.announcement'], text: ev.target.value })} />}</Field>
        <Field id="ann-link" label="Link (optional)" hint="/path or https://…" error={e('store.announcement.link')}>{(a) => <Input {...a} value={s['store.announcement'].link} onChange={(ev) => up('store.announcement', { ...s['store.announcement'], link: ev.target.value })} />}</Field>
      </Section>
      <Section title="Bank transfer" description="Shown at checkout when enabled. Transfers are only marked paid after a staff member confirms the money arrived.">
        <Switch checked={s['bank.transfer'].enabled} onChange={(v) => up('bank.transfer', { ...s['bank.transfer'], enabled: v })} label="Offer bank transfer" />
        <div className="grid gap-4 sm:grid-cols-3">
          {(['bankName', 'accountName', 'accountNumber'] as const).map((k) => (
            <Field key={k} id={`bank-${k}`} label={{ bankName: 'Bank', accountName: 'Account name', accountNumber: 'Account number (NUBAN)' }[k]} error={e(`bank.transfer.${k}`)}>
              {(a) => <Input {...a} inputMode={k === 'accountNumber' ? 'numeric' : undefined} maxLength={k === 'accountNumber' ? 10 : undefined} value={s['bank.transfer'][k]} onChange={(ev) => up('bank.transfer', { ...s['bank.transfer'], [k]: ev.target.value })} />}
            </Field>
          ))}
        </div>
        <Field id="bank-ins" label="Instructions" error={e('bank.transfer.instructions')}>{(a) => <textarea {...a} rows={2} className={textareaCls} value={s['bank.transfer'].instructions} onChange={(ev) => up('bank.transfer', { ...s['bank.transfer'], instructions: ev.target.value })} placeholder="e.g. Use your order number as the payment reference." />}</Field>
      </Section>
      <Section title="SEO defaults">
        <Field id="seo-t" label="Default title" error={e('seo.defaults.title')}>{(a) => <Input {...a} value={s['seo.defaults'].title} onChange={(ev) => up('seo.defaults', { ...s['seo.defaults'], title: ev.target.value })} />}</Field>
        <Field id="seo-d" label="Default description" error={e('seo.defaults.description')}>{(a) => <textarea {...a} rows={2} maxLength={320} className={textareaCls} value={s['seo.defaults'].description} onChange={(ev) => up('seo.defaults', { ...s['seo.defaults'], description: ev.target.value })} />}</Field>
        <Field id="seo-i" label="Default share image" hint="Shown when a link is shared on WhatsApp, Facebook or X (about 1200 × 630)" error={e('seo.defaults.ogImageUrl')}>{(a) => <ImageField inputProps={a} value={s['seo.defaults'].ogImageUrl} onChange={(v) => up('seo.defaults', { ...s['seo.defaults'], ogImageUrl: v })} maxSide={1200} />}</Field>
      </Section>
      <Section title="Maintenance mode" description="Customers see a maintenance message; signed-in staff can still browse the store.">
        <Switch checked={s['store.maintenance'].enabled} onChange={(v) => up('store.maintenance', { ...s['store.maintenance'], enabled: v })} label="Store in maintenance mode" />
        <Field id="mnt" label="Message">{(a) => <Input {...a} value={s['store.maintenance'].message} onChange={(ev) => up('store.maintenance', { ...s['store.maintenance'], message: ev.target.value })} />}</Field>
      </Section>
      <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 p-3 backdrop-blur md:left-64">
        <div className="mx-auto flex max-w-6xl justify-end"><Button type="submit" loading={save.isPending}>Save settings</Button></div>
      </div>
    </form>
  );
}

// ───────────── Delivery ─────────────

interface Rate { state: string; city: string | null; fee: string; estimatedDaysMin: number | null; estimatedDaysMax: number | null; isActive: boolean }
interface Zone { id: string; name: string; states: string[]; baseFee: string; freeShippingThreshold: string | null; estimatedDaysMin: number | null; estimatedDaysMax: number | null; isActive: boolean; sortOrder: number; rates: Rate[] }
interface Pickup { id: string; name: string; address: string; city: string; state: string; phone: string | null; openingHours: string | null; isActive: boolean }

function ZoneDialog({ zone, onClose }: { zone: Zone | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [z, setZ] = useState(() => ({
    name: zone?.name ?? '', states: zone?.states ?? [], baseFee: zone?.baseFee ?? '', freeShippingThreshold: zone?.freeShippingThreshold ?? '',
    estimatedDaysMin: zone?.estimatedDaysMin?.toString() ?? '', estimatedDaysMax: zone?.estimatedDaysMax?.toString() ?? '', isActive: zone?.isActive ?? true,
    sortOrder: zone?.sortOrder ?? 0,
    rates: (zone?.rates ?? []).map((r) => ({ state: r.state, city: r.city ?? '', fee: r.fee })),
  }));
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const m = useMutation({
    mutationFn: () => {
      const body = {
        ...z,
        estimatedDaysMin: z.estimatedDaysMin === '' ? null : Number(z.estimatedDaysMin),
        estimatedDaysMax: z.estimatedDaysMax === '' ? null : Number(z.estimatedDaysMax),
        rates: z.rates.map((r) => ({ ...r, city: r.city || null })),
      };
      return zone ? api(`/admin/delivery/zones/${zone.id}`, { method: 'PUT', body }) : api('/admin/delivery/zones', { method: 'POST', body });
    },
    onSuccess: () => { toast.success('Delivery zone saved'); qc.invalidateQueries({ queryKey: ['admin', 'delivery'] }); onClose(); },
    onError: (e) => setErrors(e instanceof ApiError && e.fields ? e.fields : { _: [e.message] }),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Delivery zone">
        <form className="space-y-3" onSubmit={(ev) => { ev.preventDefault(); setErrors({}); m.mutate(); }} noValidate>
          <h2 className="text-lg font-semibold">{zone ? 'Edit delivery zone' : 'New delivery zone'}</h2>
          {(errors._ || Object.keys(errors).length > 0) && <Alert variant="error">{errors._?.[0] ?? Object.entries(errors).map(([k, v]) => `${k}: ${v[0]}`).join(' · ')}</Alert>}
          <Field id="z-name" label="Zone name">{(a) => <Input {...a} value={z.name} onChange={(ev) => setZ({ ...z, name: ev.target.value })} placeholder="e.g. Lagos Mainland" />}</Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="z-fee" label="Base fee (₦)" hint="Charged for any state below">{(a) => <Input {...a} inputMode="decimal" value={z.baseFee} onChange={(ev) => setZ({ ...z, baseFee: ev.target.value })} />}</Field>
            <Field id="z-free" label="Free delivery from (₦, optional)">{(a) => <Input {...a} inputMode="decimal" value={z.freeShippingThreshold} onChange={(ev) => setZ({ ...z, freeShippingThreshold: ev.target.value })} />}</Field>
            <Field id="z-min" label="Delivery days (min)">{(a) => <Input {...a} inputMode="numeric" value={z.estimatedDaysMin} onChange={(ev) => setZ({ ...z, estimatedDaysMin: ev.target.value })} />}</Field>
            <Field id="z-max" label="Delivery days (max)">{(a) => <Input {...a} inputMode="numeric" value={z.estimatedDaysMax} onChange={(ev) => setZ({ ...z, estimatedDaysMax: ev.target.value })} />}</Field>
          </div>
          <fieldset>
            <legend className="mb-1 text-sm font-medium">States covered by the base fee</legend>
            <div className="grid max-h-40 grid-cols-2 gap-1 overflow-y-auto rounded border p-2 text-sm sm:grid-cols-3">
              {NIGERIAN_STATES.map((st) => (
                <label key={st} className="flex items-center gap-1.5">
                  <input type="checkbox" checked={z.states.includes(st)} onChange={(ev) => setZ({ ...z, states: ev.target.checked ? [...z.states, st] : z.states.filter((x) => x !== st) })} /> {st}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Specific rates (override the base fee for a state or city)</legend>
            {z.rates.map((r, i) => (
              <div key={i} className="grid grid-cols-[1fr_1fr_100px_auto] gap-2">
                <select aria-label={`Rate ${i + 1} state`} className={cn(selectCls, 'h-10')} value={r.state} onChange={(ev) => setZ({ ...z, rates: z.rates.map((x, j) => (j === i ? { ...x, state: ev.target.value } : x)) })}>
                  {NIGERIAN_STATES.map((st) => <option key={st}>{st}</option>)}
                </select>
                <Input aria-label={`Rate ${i + 1} city`} placeholder="City (optional)" value={r.city} onChange={(ev) => setZ({ ...z, rates: z.rates.map((x, j) => (j === i ? { ...x, city: ev.target.value } : x)) })} className="h-10" />
                <Input aria-label={`Rate ${i + 1} fee`} placeholder="Fee" inputMode="decimal" value={r.fee} onChange={(ev) => setZ({ ...z, rates: z.rates.map((x, j) => (j === i ? { ...x, fee: ev.target.value } : x)) })} className="h-10" />
                <Button type="button" variant="ghost" size="icon" onClick={() => setZ({ ...z, rates: z.rates.filter((_, j) => j !== i) })} aria-label={`Remove rate ${i + 1}`}><Trash2 /></Button>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" onClick={() => setZ({ ...z, rates: [...z.rates, { state: 'Lagos', city: '', fee: '' }] })}><Plus /> Add rate</Button>
          </fieldset>
          <Switch checked={z.isActive} onChange={(v) => setZ({ ...z, isActive: v })} label="Active" />
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={m.isPending}>Save zone</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PickupDialog({ pickup, onClose }: { pickup: Pickup | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [p, setP] = useState({ name: pickup?.name ?? '', address: pickup?.address ?? '', city: pickup?.city ?? '', state: pickup?.state ?? 'Lagos', phone: pickup?.phone ?? '', openingHours: pickup?.openingHours ?? '', isActive: pickup?.isActive ?? true });
  const [error, setError] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: () => (pickup ? api(`/admin/delivery/pickups/${pickup.id}`, { method: 'PUT', body: p }) : api('/admin/delivery/pickups', { method: 'POST', body: p })),
    onSuccess: () => { toast.success('Pickup location saved'); qc.invalidateQueries({ queryKey: ['admin', 'delivery'] }); onClose(); },
    onError: (e) => setError(e instanceof ApiError && e.fields ? Object.entries(e.fields).map(([k, v]) => `${k}: ${v[0]}`).join(' · ') : e.message),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Pickup location" className="max-w-lg">
        <form className="space-y-3" onSubmit={(ev) => { ev.preventDefault(); setError(null); m.mutate(); }} noValidate>
          <h2 className="text-lg font-semibold">{pickup ? 'Edit pickup location' : 'New pickup location'}</h2>
          {error && <Alert variant="error">{error}</Alert>}
          <Field id="p-name" label="Name">{(a) => <Input {...a} value={p.name} onChange={(ev) => setP({ ...p, name: ev.target.value })} />}</Field>
          <Field id="p-addr" label="Address">{(a) => <Input {...a} value={p.address} onChange={(ev) => setP({ ...p, address: ev.target.value })} />}</Field>
          <div className="grid grid-cols-2 gap-3">
            <Field id="p-city" label="City">{(a) => <Input {...a} value={p.city} onChange={(ev) => setP({ ...p, city: ev.target.value })} />}</Field>
            <Field id="p-state" label="State">{(a) => <select {...a} className={selectCls} value={p.state} onChange={(ev) => setP({ ...p, state: ev.target.value })}>{NIGERIAN_STATES.map((st) => <option key={st}>{st}</option>)}</select>}</Field>
          </div>
          <Field id="p-phone" label="Phone (optional)">{(a) => <Input {...a} value={p.phone} onChange={(ev) => setP({ ...p, phone: ev.target.value })} />}</Field>
          <Field id="p-hours" label="Opening hours (optional)">{(a) => <Input {...a} value={p.openingHours} onChange={(ev) => setP({ ...p, openingHours: ev.target.value })} />}</Field>
          <Switch checked={p.isActive} onChange={(v) => setP({ ...p, isActive: v })} label="Active" />
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={m.isPending}>Save</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function Delivery() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'delivery'], queryFn: () => api<{ zones: Zone[]; pickups: Pickup[] }>('/admin/delivery') });
  const [zone, setZone] = useState<Zone | null | 'new'>(null);
  const [pickup, setPickup] = useState<Pickup | null | 'new'>(null);
  const [deleting, setDeleting] = useState<{ kind: 'zone' | 'pickup'; id: string; name: string } | null>(null);
  const del = useMutation({
    mutationFn: (d: { kind: 'zone' | 'pickup'; id: string }) => api<{ deactivated?: boolean }>(`/admin/delivery/${d.kind === 'zone' ? 'zones' : 'pickups'}/${d.id}`, { method: 'DELETE' }),
    onSuccess: (r) => { toast.success(r.deactivated ? 'Zone has order history, so it was deactivated instead' : 'Deleted'); qc.invalidateQueries({ queryKey: ['admin', 'delivery'] }); setDeleting(null); },
    onError: (e) => { toast.error(e.message); setDeleting(null); },
  });
  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.isError) return <Alert variant="error">{q.error.message}</Alert>;
  return (
    <div className="space-y-8">
      <div>
        <PageHeader title="Delivery zones" description="Customers can only get delivery to states covered here; the cheapest matching zone is used. City rates override state rates, which override the base fee." actions={<Button size="sm" onClick={() => setZone('new')}><Plus /> Add zone</Button>} />
        {q.data.zones.length === 0 ? <EmptyState icon={Truck} title="No delivery zones yet">Until you add one, checkout can’t offer delivery (pickup only, if configured).</EmptyState> : (
          <Table caption="Delivery zones" minWidth={720}>
            <thead><tr><Th>Zone</Th><Th>States</Th><Th className="text-right">Base fee</Th><Th className="text-right">Free from</Th><Th>Days</Th><Th>Status</Th><Th /></tr></thead>
            <tbody>
              {q.data.zones.map((z) => (
                <tr key={z.id}>
                  <Td className="font-medium">{z.name}{z.rates.length > 0 && <span className="block text-xs text-muted-foreground">{z.rates.length} specific rate(s)</span>}</Td>
                  <Td className="max-w-xs text-xs">{z.states.join(', ') || '—'}</Td>
                  <Td className="text-right tabular-nums">{formatNaira(z.baseFee)}</Td>
                  <Td className="text-right tabular-nums">{z.freeShippingThreshold ? formatNaira(z.freeShippingThreshold) : '—'}</Td>
                  <Td>{z.estimatedDaysMin ?? '?'}–{z.estimatedDaysMax ?? '?'}</Td>
                  <Td><Badge variant={z.isActive ? 'success' : 'muted'}>{z.isActive ? 'Active' : 'Inactive'}</Badge></Td>
                  <Td className="text-right">
                    <Button variant="ghost" size="icon" onClick={() => setZone(z)} aria-label={`Edit ${z.name}`}><Pencil /></Button>
                    <Button variant="ghost" size="icon" onClick={() => setDeleting({ kind: 'zone', id: z.id, name: z.name })} aria-label={`Delete ${z.name}`}><Trash2 /></Button>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </div>
      <div>
        <PageHeader title="Pickup locations" actions={<Button size="sm" onClick={() => setPickup('new')}><Plus /> Add location</Button>} />
        {q.data.pickups.length === 0 ? <EmptyState icon={MapPin} title="No pickup locations" /> : (
          <Table caption="Pickup locations" minWidth={600}>
            <thead><tr><Th>Name</Th><Th>Address</Th><Th>Hours</Th><Th>Status</Th><Th /></tr></thead>
            <tbody>
              {q.data.pickups.map((p) => (
                <tr key={p.id}>
                  <Td className="font-medium">{p.name}</Td>
                  <Td>{p.address}, {p.city}, {p.state}</Td>
                  <Td>{p.openingHours ?? '—'}</Td>
                  <Td><Badge variant={p.isActive ? 'success' : 'muted'}>{p.isActive ? 'Active' : 'Inactive'}</Badge></Td>
                  <Td className="text-right">
                    <Button variant="ghost" size="icon" onClick={() => setPickup(p)} aria-label={`Edit ${p.name}`}><Pencil /></Button>
                    <Button variant="ghost" size="icon" onClick={() => setDeleting({ kind: 'pickup', id: p.id, name: p.name })} aria-label={`Delete ${p.name}`}><Trash2 /></Button>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </div>
      {zone && <ZoneDialog zone={zone === 'new' ? null : zone} onClose={() => setZone(null)} />}
      {pickup && <PickupDialog pickup={pickup === 'new' ? null : pickup} onClose={() => setPickup(null)} />}
      <ConfirmDialog open={Boolean(deleting)} onOpenChange={(o) => !o && setDeleting(null)} title={`Delete “${deleting?.name}”?`} body="This can’t be undone. Zones used by past orders are deactivated instead of deleted." confirmLabel="Delete" destructive loading={del.isPending} onConfirm={() => deleting && del.mutate(deleting)} />
    </div>
  );
}
