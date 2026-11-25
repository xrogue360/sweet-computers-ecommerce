import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check, FileText, Flag, HelpCircle, KeyRound, LifeBuoy, MessageSquare, Pencil, Plus, Star, Trash2, X } from 'lucide-react';
import { POLICY_SLUGS } from '@shared/engage';
import { ConfirmDialog, Pager, PageHeader, SearchInput, Switch, Table, Td, Th, selectCls, textareaCls } from '@/components/admin/kit';
import { Markdown } from '@/components/shared/Markdown';
import { Stars } from '@/components/product/ProductBits';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/input';
import { Alert, Badge, Card, EmptyState, Skeleton } from '@/components/ui/misc';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';

const when = (d: string | null) => (d ? new Date(d).toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
type Errors = Record<string, string[]>;
const errOf = (e: unknown): Errors => (e instanceof ApiError && e.fields ? e.fields : { _: [(e as Error).message] });

function Tabs<T extends string>({ value, options, onChange, counts }: { value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void; counts?: Partial<Record<T, number>> }) {
  return (
    <div role="tablist" className="mb-4 flex gap-1 overflow-x-auto border-b">
      {options.map((o) => (
        <button key={o.value} role="tab" type="button" aria-selected={value === o.value} onClick={() => onChange(o.value)} className={cn('-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-semibold', value === o.value ? 'border-primary text-primary' : 'border-transparent text-muted-foreground')}>
          {o.label}{counts?.[o.value] ? ` (${counts[o.value]})` : ''}
        </button>
      ))}
    </div>
  );
}

// ───────────── Reviews ─────────────

/* eslint-disable @typescript-eslint/no-explicit-any */
export function Reviews() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const status = (params.get('status') ?? 'PENDING') as 'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL';
  const reported = params.get('reported') === '1';
  const page = Number(params.get('page') ?? 1);
  const q = useQuery({
    queryKey: ['admin', 'reviews', status, reported, page],
    queryFn: () => api<{ reviews: any[]; total: number; page: number; pageCount: number; counts: Record<string, number>; reportedCount: number }>(`/admin/reviews?status=${reported ? 'APPROVED' : status}${reported ? '&reported=1' : ''}&page=${page}`),
    placeholderData: keepPreviousData,
  });
  const done = () => { qc.invalidateQueries({ queryKey: ['admin', 'reviews'] }); qc.invalidateQueries({ queryKey: ['catalog'] }); };
  const moderate = useMutation({
    mutationFn: ({ id, status: s }: { id: string; status: string }) => api(`/admin/reviews/${id}`, { method: 'PATCH', body: { status: s } }),
    onSuccess: (_d, v) => { toast.success(v.status === 'APPROVED' ? 'Review published' : v.status === 'REJECTED' ? 'Review rejected' : 'Moved back to pending'); done(); },
    onError: (e) => toast.error(e.message),
  });
  const dismiss = useMutation({ mutationFn: (id: string) => api(`/admin/reviews/${id}/dismiss-reports`, { method: 'POST' }), onSuccess: () => { toast.success('Reports dismissed'); done(); } });
  const tab = reported ? 'REPORTED' : status;
  const setTab = (v: string) => setParams(v === 'REPORTED' ? { reported: '1' } : { status: v });
  return (
    <div>
      <PageHeader title="Reviews" description="New and edited reviews stay hidden until approved. Product ratings use approved reviews only." />
      <Tabs
        value={tab}
        onChange={setTab}
        counts={{ PENDING: q.data?.counts.PENDING, REPORTED: q.data?.reportedCount }}
        options={[{ value: 'PENDING', label: 'Pending' }, { value: 'REPORTED', label: 'Reported' }, { value: 'APPROVED', label: 'Approved' }, { value: 'REJECTED', label: 'Rejected' }, { value: 'ALL', label: 'All' }] as const}
      />
      {q.isPending ? <Skeleton className="h-60" /> : q.isError ? <Alert variant="error">{q.error.message}</Alert> : q.data.reviews.length === 0 ? <EmptyState icon={Star} title="Nothing here" /> : (
        <>
          <ul className="space-y-3">
            {q.data.reviews.map((r) => (
              <li key={r.id}>
                <Card className="space-y-2 p-4 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <Stars value={r.rating} showCount={false} />
                    {r.title && <strong>{r.title}</strong>}
                    <Badge variant={r.status === 'APPROVED' ? 'success' : r.status === 'REJECTED' ? 'muted' : 'warning'}>{r.status.toLowerCase()}</Badge>
                    {r.isVerifiedPurchase && <Badge variant="success">Verified purchase</Badge>}
                  </div>
                  <p className="whitespace-pre-line">{r.body}</p>
                  <p className="text-xs text-muted-foreground">
                    {r.user.firstName} {r.user.lastName} ({r.user.email}) on <Link to={`/product/${r.product.slug}`} className="text-primary hover:underline">{r.product.title}</Link> · {when(r.createdAt)}
                  </p>
                  {r.reports.length > 0 && (
                    <Alert variant="error" title={`Reported ${r.reports.length} time(s)`}>
                      <ul className="list-disc pl-4">{r.reports.map((x: any, i: number) => <li key={i}>{x.reason}</li>)}</ul>
                    </Alert>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {r.status !== 'APPROVED' && <Button size="sm" onClick={() => moderate.mutate({ id: r.id, status: 'APPROVED' })}><Check /> Approve</Button>}
                    {r.status !== 'REJECTED' && <Button size="sm" variant="outline" onClick={() => moderate.mutate({ id: r.id, status: 'REJECTED' })}><X /> Reject</Button>}
                    {r.reports.length > 0 && <Button size="sm" variant="ghost" onClick={() => dismiss.mutate(r.id)}><Flag /> Dismiss reports</Button>}
                  </div>
                </Card>
              </li>
            ))}
          </ul>
          <Pager page={q.data.page} pageCount={q.data.pageCount} total={q.data.total} onPage={(p) => { const n = new URLSearchParams(params); n.set('page', String(p)); setParams(n); }} />
        </>
      )}
    </div>
  );
}

// ───────────── Support ─────────────

function TicketDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'ticket', id], queryFn: () => api<{ ticket: any; staff: { id: string; firstName: string; lastName: string }[] }>(`/admin/support/${id}`) });
  const [reply, setReply] = useState('');
  const refresh = () => { qc.invalidateQueries({ queryKey: ['admin', 'ticket', id] }); qc.invalidateQueries({ queryKey: ['admin', 'support'] }); };
  const send = useMutation({
    mutationFn: () => api<{ emailStatus: string }>(`/admin/support/${id}/reply`, { method: 'POST', body: { body: reply } }),
    onSuccess: (r) => { setReply(''); refresh(); toast.success(r.emailStatus === 'sent' ? 'Reply sent' : 'Reply saved — email isn’t configured, so the customer wasn’t emailed'); },
    onError: (e) => toast.error(e.message),
  });
  const update = useMutation({ mutationFn: (body: Record<string, unknown>) => api(`/admin/support/${id}`, { method: 'PATCH', body }), onSuccess: refresh, onError: (e) => toast.error(e.message) });
  const t = q.data?.ticket;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Support request">
        {!t ? <Skeleton className="h-60" /> : (
          <div className="space-y-4 text-sm">
            <div>
              <h2 className="pr-8 text-lg font-semibold">{t.subject}</h2>
              <p className="text-muted-foreground">{t.ticketNumber} · {t.name} · <a href={`mailto:${t.email}`} className="text-primary">{t.email}</a>{t.phone ? ` · ${t.phone}` : ''}{t.order ? ` · Order ${t.order.orderNumber}` : ''}</p>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <select aria-label="Status" className={cn(selectCls, 'h-10')} value={t.status} onChange={(e) => update.mutate({ status: e.target.value })}>
                <option value="OPEN">Open</option><option value="PENDING_CUSTOMER">Waiting on customer</option><option value="RESOLVED">Resolved</option><option value="CLOSED">Closed</option>
              </select>
              <select aria-label="Priority" className={cn(selectCls, 'h-10')} value={t.priority} onChange={(e) => update.mutate({ priority: e.target.value })}>
                <option value="LOW">Low</option><option value="NORMAL">Normal</option><option value="HIGH">High</option><option value="URGENT">Urgent</option>
              </select>
              <select aria-label="Assigned to" className={cn(selectCls, 'h-10')} value={t.assignedToId ?? ''} onChange={(e) => update.mutate({ assignedToId: e.target.value || null })}>
                <option value="">Unassigned</option>{q.data!.staff.map((s) => <option key={s.id} value={s.id}>{s.firstName} {s.lastName}</option>)}
              </select>
            </div>
            <ol className="max-h-80 space-y-2 overflow-y-auto">
              {t.messages.map((m: any) => (
                <li key={m.id} className={cn('rounded-lg p-3', m.isStaff ? 'ml-6 bg-secondary' : 'mr-6 border')}>
                  <p className="whitespace-pre-line">{m.body}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{m.isStaff ? `${m.author?.firstName ?? 'Staff'} (staff)` : t.name} · {when(m.createdAt)}</p>
                </li>
              ))}
            </ol>
            <form onSubmit={(e) => { e.preventDefault(); if (reply.trim()) send.mutate(); }} className="space-y-2">
              <label htmlFor="reply" className="text-sm font-medium">Reply to customer</label>
              <textarea id="reply" rows={4} className={textareaCls} value={reply} onChange={(e) => setReply(e.target.value)} />
              <div className="flex justify-end"><Button type="submit" loading={send.isPending} disabled={!reply.trim()}><MessageSquare /> Send reply</Button></div>
            </form>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function Support() {
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? 'OPEN';
  const qs = new URLSearchParams(params);
  qs.delete('ticket');
  const q = useQuery({
    queryKey: ['admin', 'support', qs.toString()],
    queryFn: () => api<{ tickets: any[]; total: number; page: number; pageCount: number; counts: Record<string, number> }>(`/admin/support?${qs}`),
    placeholderData: keepPreviousData,
  });
  const open = params.get('ticket');
  const set = (k: string, v: string | null) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); if (k !== 'page' && k !== 'ticket') n.delete('page'); setParams(n); };
  return (
    <div>
      <PageHeader title="Support requests" description="Requests from the contact form and customer accounts. Replies are emailed to the customer when email is configured." />
      <Tabs value={status} onChange={(v) => set('status', v)} counts={q.data?.counts} options={[{ value: 'OPEN', label: 'Open' }, { value: 'PENDING_CUSTOMER', label: 'Waiting on customer' }, { value: 'RESOLVED', label: 'Resolved' }, { value: 'CLOSED', label: 'Closed' }, { value: 'ALL', label: 'All' }] as const} />
      <div className="mb-4"><SearchInput value={params.get('q') ?? ''} onChange={(v) => set('q', v)} placeholder="Search ticket, email or subject" /></div>
      {q.isPending ? <Skeleton className="h-60" /> : q.isError ? <Alert variant="error">{q.error.message}</Alert> : q.data.tickets.length === 0 ? <EmptyState icon={LifeBuoy} title="No requests here" /> : (
        <>
          <Table caption="Support tickets" minWidth={720}>
            <thead><tr><Th>Ticket</Th><Th>Subject</Th><Th>From</Th><Th>Priority</Th><Th>Updated</Th><Th className="text-right">Msgs</Th></tr></thead>
            <tbody>
              {q.data.tickets.map((t) => (
                <tr key={t.id} className="cursor-pointer hover:bg-muted/40" onClick={() => set('ticket', t.id)}>
                  <Td className="font-mono text-xs">{t.ticketNumber}</Td>
                  <Td><button type="button" className="text-left font-medium hover:text-primary">{t.subject}</button>{t.order && <span className="block text-xs text-muted-foreground">Order {t.order.orderNumber}</span>}</Td>
                  <Td>{t.name}<span className="block text-xs text-muted-foreground">{t.email}</span></Td>
                  <Td><Badge variant={t.priority === 'URGENT' || t.priority === 'HIGH' ? 'warning' : 'muted'}>{t.priority.toLowerCase()}</Badge></Td>
                  <Td className="text-xs">{when(t.updatedAt)}</Td>
                  <Td className="text-right">{t._count.messages}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Pager page={q.data.page} pageCount={q.data.pageCount} total={q.data.total} onPage={(p) => set('page', String(p))} />
        </>
      )}
      {open && <TicketDetail id={open} onClose={() => set('ticket', null)} />}
    </div>
  );
}

// ───────────── FAQ ─────────────

interface Faq { id: string; question: string; answer: string; category: string | null; sortOrder: number; isVisible: boolean }

export function FaqAdmin() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'faq'], queryFn: () => api<{ items: Faq[] }>('/admin/faq').then((r) => r.items) });
  const [f, setF] = useState<(Omit<Faq, 'id' | 'sortOrder' | 'category'> & { id?: string; category: string; sortOrder: string }) | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const done = () => { qc.invalidateQueries({ queryKey: ['admin', 'faq'] }); qc.invalidateQueries({ queryKey: ['public', 'faq'] }); };
  const save = useMutation({
    mutationFn: () => (f?.id ? api(`/admin/faq/${f.id}`, { method: 'PUT', body: f }) : api('/admin/faq', { method: 'POST', body: f })),
    onSuccess: () => { toast.success('FAQ saved'); done(); setF(null); },
    onError: (e) => setErrors(errOf(e)),
  });
  const del = useMutation({ mutationFn: (id: string) => api(`/admin/faq/${id}`, { method: 'DELETE' }), onSuccess: () => { toast.success('Deleted'); done(); } });
  return (
    <div>
      <PageHeader title="FAQ" description="Shown on the public FAQ page. Answers support **bold**, lists and links." actions={<Button size="sm" onClick={() => { setErrors({}); setF({ question: '', answer: '', category: '', sortOrder: '0', isVisible: true }); }}><Plus /> Add question</Button>} />
      {q.isPending ? <Skeleton className="h-40" /> : q.isError ? <Alert variant="error">{q.error.message}</Alert> : q.data.length === 0 ? <EmptyState icon={HelpCircle} title="No FAQ entries yet" /> : (
        <ul className="space-y-2">
          {q.data.map((it) => (
            <li key={it.id}>
              <Card className={cn('flex items-start justify-between gap-3 p-4 text-sm', !it.isVisible && 'opacity-60')}>
                <div><p className="font-semibold">{it.question}</p><p className="text-xs text-muted-foreground">{it.category ?? 'General'} · order {it.sortOrder}{!it.isVisible && ' · hidden'}</p></div>
                <div className="flex shrink-0">
                  <Button variant="ghost" size="icon" onClick={() => { setErrors({}); setF({ ...it, category: it.category ?? '', sortOrder: String(it.sortOrder) }); }} aria-label="Edit"><Pencil /></Button>
                  <Button variant="ghost" size="icon" onClick={() => del.mutate(it.id)} aria-label="Delete"><Trash2 /></Button>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={Boolean(f)} onOpenChange={(o) => !o && setF(null)}>
        <DialogContent title="FAQ entry">
          {f && (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); setErrors({}); save.mutate(); }} noValidate>
              <h2 className="text-lg font-semibold">{f.id ? 'Edit question' : 'New question'}</h2>
              {Object.keys(errors).length > 0 && <Alert variant="error">{errors._?.[0] ?? Object.entries(errors).map(([k, v]) => `${k}: ${v[0]}`).join(' · ')}</Alert>}
              <Field id="faq-q" label="Question">{(a) => <Input {...a} value={f.question} onChange={(e) => setF({ ...f, question: e.target.value })} />}</Field>
              <Field id="faq-a" label="Answer">{(a) => <textarea {...a} rows={6} className={textareaCls} value={f.answer} onChange={(e) => setF({ ...f, answer: e.target.value })} />}</Field>
              <div className="grid grid-cols-2 gap-3">
                <Field id="faq-c" label="Group (optional)">{(a) => <Input {...a} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} placeholder="e.g. Delivery" />}</Field>
                <Field id="faq-o" label="Order">{(a) => <Input {...a} inputMode="numeric" value={f.sortOrder} onChange={(e) => setF({ ...f, sortOrder: e.target.value })} />}</Field>
              </div>
              <Switch checked={f.isVisible} onChange={(v) => setF({ ...f, isVisible: v })} label="Visible" />
              <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setF(null)}>Cancel</Button><Button type="submit" loading={save.isPending}>Save</Button></div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ───────────── Pages (policies) ─────────────

interface Page { id: string; slug: string; title: string; body: string; isPublished: boolean; seoTitle: string | null; seoDescription: string | null; updatedAt: string }

function PageEditor({ page, initial, onClose }: { page: Page | null; initial?: { slug: string; title: string }; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ slug: page?.slug ?? initial?.slug ?? '', title: page?.title ?? initial?.title ?? '', body: page?.body ?? '', isPublished: page?.isPublished ?? false, seoTitle: page?.seoTitle ?? '', seoDescription: page?.seoDescription ?? '' });
  const [preview, setPreview] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const m = useMutation({
    mutationFn: () => (page ? api(`/admin/pages/${page.id}`, { method: 'PUT', body: f }) : api('/admin/pages', { method: 'POST', body: f })),
    onSuccess: () => { toast.success('Page saved'); qc.invalidateQueries({ queryKey: ['admin', 'pages'] }); qc.invalidateQueries({ queryKey: ['public', 'pages'] }); onClose(); },
    onError: (e) => setErrors(errOf(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Page editor" className="max-w-4xl">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); setErrors({}); m.mutate(); }} noValidate>
          <h2 className="text-lg font-semibold">{page ? 'Edit page' : 'New page'}</h2>
          {Object.keys(errors).length > 0 && <Alert variant="error">{errors._?.[0] ?? Object.entries(errors).map(([k, v]) => `${k}: ${v[0]}`).join(' · ')}</Alert>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="pg-title" label="Title">{(a) => <Input {...a} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />}</Field>
            <Field id="pg-slug" label="URL" hint={`/pages/${f.slug || '…'}`}>{(a) => <Input {...a} value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value.toLowerCase() })} />}</Field>
          </div>
          <div className="flex gap-2 text-sm">
            <Button type="button" size="sm" variant={preview ? 'outline' : 'secondary'} onClick={() => setPreview(false)}>Write</Button>
            <Button type="button" size="sm" variant={preview ? 'secondary' : 'outline'} onClick={() => setPreview(true)}>Preview</Button>
            <span className="self-center text-xs text-muted-foreground"># Heading, - bullet, **bold**, [link](https://…)</span>
          </div>
          {preview ? (
            <Card className="max-h-[50vh] overflow-y-auto p-4 text-sm"><Markdown source={f.body || 'Nothing written yet.'} /></Card>
          ) : (
            <textarea aria-label="Page content" rows={16} className={cn(textareaCls, 'font-mono')} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} placeholder="Write your policy here. Have your own legal text reviewed — the store doesn’t generate policies." />
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="pg-st" label="SEO title (optional)">{(a) => <Input {...a} value={f.seoTitle} onChange={(e) => setF({ ...f, seoTitle: e.target.value })} />}</Field>
            <Field id="pg-sd" label="SEO description (optional)">{(a) => <Input {...a} value={f.seoDescription} onChange={(e) => setF({ ...f, seoDescription: e.target.value })} />}</Field>
          </div>
          <Switch checked={f.isPublished} onChange={(v) => setF({ ...f, isPublished: v })} label="Published (visible and linked in the footer)" />
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={m.isPending}>Save page</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function Pages() {
  const q = useQuery({ queryKey: ['admin', 'pages'], queryFn: () => api<{ pages: Page[] }>('/admin/pages').then((r) => r.pages) });
  const qc = useQueryClient();
  const [editing, setEditing] = useState<{ page: Page | null; initial?: { slug: string; title: string } } | null>(null);
  const [deleting, setDeleting] = useState<Page | null>(null);
  const del = useMutation({ mutationFn: (id: string) => api(`/admin/pages/${id}`, { method: 'DELETE' }), onSuccess: () => { toast.success('Page deleted'); qc.invalidateQueries({ queryKey: ['admin', 'pages'] }); setDeleting(null); } });
  const existing = new Set(q.data?.map((p) => p.slug));
  const missing = POLICY_SLUGS.filter((p) => !existing.has(p.slug));
  return (
    <div>
      <PageHeader title="Pages & policies" description="Privacy, terms, returns and other pages. Published pages appear in the footer. Nothing is pre-written — add your own (legally reviewed) text." actions={<Button size="sm" onClick={() => setEditing({ page: null })}><Plus /> New page</Button>} />
      {missing.length > 0 && (
        <Card className="mb-4 p-4 text-sm">
          <p className="mb-2 font-medium">Suggested pages you haven’t created yet:</p>
          <div className="flex flex-wrap gap-2">{missing.map((p) => <Button key={p.slug} size="sm" variant="outline" onClick={() => setEditing({ page: null, initial: p })}><Plus /> {p.title}</Button>)}</div>
        </Card>
      )}
      {q.isPending ? <Skeleton className="h-40" /> : q.isError ? <Alert variant="error">{q.error.message}</Alert> : q.data.length === 0 ? <EmptyState icon={FileText} title="No pages yet" /> : (
        <Table caption="Pages" minWidth={560}>
          <thead><tr><Th>Title</Th><Th>URL</Th><Th>Status</Th><Th>Updated</Th><Th /></tr></thead>
          <tbody>
            {q.data.map((p) => (
              <tr key={p.id}>
                <Td className="font-medium">{p.title}</Td>
                <Td className="font-mono text-xs">{p.isPublished ? <a href={`/pages/${p.slug}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">/pages/{p.slug}</a> : `/pages/${p.slug}`}</Td>
                <Td><Badge variant={p.isPublished ? 'success' : 'muted'}>{p.isPublished ? 'Published' : 'Draft'}</Badge></Td>
                <Td className="text-xs">{when(p.updatedAt)}</Td>
                <Td className="text-right">
                  <Button variant="ghost" size="icon" onClick={() => setEditing({ page: p })} aria-label={`Edit ${p.title}`}><Pencil /></Button>
                  <Button variant="ghost" size="icon" onClick={() => setDeleting(p)} aria-label={`Delete ${p.title}`}><Trash2 /></Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {editing && <PageEditor page={editing.page} initial={editing.initial} onClose={() => setEditing(null)} />}
      <ConfirmDialog open={Boolean(deleting)} onOpenChange={(o) => !o && setDeleting(null)} title={`Delete “${deleting?.title}”?`} body="The page and its link in the footer are removed permanently." confirmLabel="Delete" destructive loading={del.isPending} onConfirm={() => deleting && del.mutate(deleting.id)} />
    </div>
  );
}

// ───────────── Digital fulfilment ─────────────

export function Digital() {
  const qc = useQueryClient();
  const [status, setStatus] = useState<'PENDING' | 'ISSUED' | 'ALL'>('PENDING');
  const q = useQuery({ queryKey: ['admin', 'digital', status], queryFn: () => api<{ entitlements: any[]; providers: { key: string; label: string; configured: boolean }[] }>(`/admin/digital?status=${status}`) });
  const [issuing, setIssuing] = useState<any | null>(null);
  const [form, setForm] = useState({ licenseKey: '', downloadUrl: '' });
  const [error, setError] = useState<string | null>(null);
  const issue = useMutation({
    mutationFn: () => api(`/admin/digital/${issuing.id}/issue`, { method: 'POST', body: { licenseKey: form.licenseKey || undefined, downloadUrl: form.downloadUrl || undefined } }),
    onSuccess: () => { toast.success('Licence issued and customer notified'); qc.invalidateQueries({ queryKey: ['admin', 'digital'] }); setIssuing(null); },
    onError: (e) => setError(e.message),
  });
  return (
    <div>
      <PageHeader title="Digital delivery" description="Licences are only issued for verified, paid orders. Items using a provider that isn’t connected yet wait here for manual fulfilment." />
      {q.data && (
        <Card className="mb-4 p-4 text-sm">
          <p className="mb-1 font-medium">Licence providers</p>
          <ul className="space-y-1">{q.data.providers.map((p) => <li key={p.key} className="flex items-center gap-2"><KeyRound className="size-4 text-muted-foreground" /> {p.label} — <span className={p.configured ? 'text-success' : 'text-muted-foreground'}>{p.configured ? 'ready' : 'not connected'}</span></li>)}</ul>
        </Card>
      )}
      <Tabs value={status} onChange={setStatus} options={[{ value: 'PENDING', label: 'Awaiting fulfilment' }, { value: 'ISSUED', label: 'Issued' }, { value: 'ALL', label: 'All' }] as const} />
      {q.isPending ? <Skeleton className="h-40" /> : q.isError ? <Alert variant="error">{q.error.message}</Alert> : q.data.entitlements.length === 0 ? (
        <EmptyState icon={KeyRound} title="Nothing to fulfil">Digital orders appear here once payments go live (Phase 4).</EmptyState>
      ) : (
        <Table caption="Digital entitlements" minWidth={640}>
          <thead><tr><Th>Product</Th><Th>Order</Th><Th>Customer</Th><Th>Provider</Th><Th>Status</Th><Th /></tr></thead>
          <tbody>
            {q.data.entitlements.map((e) => (
              <tr key={e.id}>
                <Td>{e.orderItem.title}<span className="block font-mono text-xs text-muted-foreground">{e.orderItem.sku}</span></Td>
                <Td className="font-mono text-xs">{e.orderItem.order.orderNumber}</Td>
                <Td>{e.orderItem.order.customerName}<span className="block text-xs text-muted-foreground">{e.orderItem.order.email}</span></Td>
                <Td>{e.provider ?? 'manual'}</Td>
                <Td><Badge variant={e.status === 'ISSUED' ? 'success' : 'warning'}>{e.status.toLowerCase()}</Badge></Td>
                <Td className="text-right">{e.status === 'PENDING' && <Button size="sm" onClick={() => { setError(null); setForm({ licenseKey: '', downloadUrl: '' }); setIssuing(e); }}>Issue</Button>}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <Dialog open={Boolean(issuing)} onOpenChange={(o) => !o && setIssuing(null)}>
        <DialogContent title="Issue licence" className="max-w-md">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); issue.mutate(); }}>
            <h2 className="text-lg font-semibold">Issue licence manually</h2>
            {error && <Alert variant="error">{error}</Alert>}
            <Field id="dg-key" label="Licence key">{(a) => <Input {...a} value={form.licenseKey} onChange={(e) => setForm({ ...form, licenseKey: e.target.value })} />}</Field>
            <Field id="dg-url" label="Download link (optional)">{(a) => <Input {...a} value={form.downloadUrl} onChange={(e) => setForm({ ...form, downloadUrl: e.target.value })} placeholder="https://…" />}</Field>
            <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setIssuing(null)}>Cancel</Button><Button type="submit" loading={issue.isPending}>Issue & notify</Button></div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
/* eslint-enable @typescript-eslint/no-explicit-any */
