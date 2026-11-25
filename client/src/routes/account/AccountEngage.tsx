import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, Copy, KeyRound, LifeBuoy, Plus, Star } from 'lucide-react';
import { Stars } from '@/components/product/ProductBits';
import { Button } from '@/components/ui/button';
import { Alert, Badge, Card, EmptyState, Skeleton } from '@/components/ui/misc';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { SupportForm } from '@/routes/Info';

const when = (d: string | null) => (d ? new Date(d).toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

interface MyReview { id: string; rating: number; title: string | null; body: string | null; status: string; isVerifiedPurchase: boolean; updatedAt: string; product: { title: string; slug: string } }

export function AccountReviews() {
  const q = useQuery({ queryKey: ['account', 'reviews'], queryFn: () => api<{ reviews: MyReview[] }>('/account/reviews').then((r) => r.reviews) });
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Your reviews</h1>
      {q.isPending ? <Skeleton className="h-40" /> : q.isError ? <Alert variant="error">{q.error.message}</Alert> : q.data.length === 0 ? (
        <EmptyState icon={Star} title="No reviews yet">You can review products from their product page.</EmptyState>
      ) : (
        <ul className="space-y-3">
          {q.data.map((r) => (
            <li key={r.id}>
              <Card className="space-y-1.5 p-4 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Link to={`/product/${r.product.slug}`} className="font-semibold hover:text-primary">{r.product.title}</Link>
                  <Badge variant={r.status === 'APPROVED' ? 'success' : r.status === 'REJECTED' ? 'muted' : 'warning'}>
                    {r.status === 'APPROVED' ? 'Published' : r.status === 'REJECTED' ? 'Not published' : 'Awaiting approval'}
                  </Badge>
                </div>
                <Stars value={r.rating} showCount={false} />
                {r.title && <p className="font-medium">{r.title}</p>}
                {r.body && <p className="whitespace-pre-line text-muted-foreground">{r.body}</p>}
                <p className="text-xs text-muted-foreground">Updated {when(r.updatedAt)}</p>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface TicketRow { id: string; ticketNumber: string; subject: string; status: string; updatedAt: string }
const STATUS: Record<string, string> = { OPEN: 'Open', PENDING_CUSTOMER: 'Awaiting your reply', RESOLVED: 'Resolved', CLOSED: 'Closed' };

export function AccountSupport() {
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const q = useQuery({ queryKey: ['account', 'support'], queryFn: () => api<{ tickets: TicketRow[] }>('/account/support').then((r) => r.tickets) });
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold">Support requests</h1>
        {!creating && <Button size="sm" onClick={() => setCreating(true)}><Plus /> New request</Button>}
      </div>
      {creating && <Card className="p-5"><SupportForm compact onDone={() => qc.invalidateQueries({ queryKey: ['account', 'support'] })} /></Card>}
      {q.isPending ? <Skeleton className="h-40" /> : q.isError ? <Alert variant="error">{q.error.message}</Alert> : q.data.length === 0 ? (
        !creating && <EmptyState icon={LifeBuoy} title="No support requests">Need help with a product or order? Start a new request.</EmptyState>
      ) : (
        <ul className="space-y-2">
          {q.data.map((t) => (
            <li key={t.id}>
              <Link to={`/account/support/${t.id}`} className="block">
                <Card className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm hover:border-primary">
                  <span><span className="font-semibold">{t.subject}</span><span className="block font-mono text-xs text-muted-foreground">{t.ticketNumber} · {when(t.updatedAt)}</span></span>
                  <Badge variant={t.status === 'PENDING_CUSTOMER' ? 'warning' : t.status === 'OPEN' ? 'default' : 'muted'}>{STATUS[t.status] ?? t.status}</Badge>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface Thread { id: string; ticketNumber: string; subject: string; status: string; order: { orderNumber: string } | null; messages: { id: string; body: string; isStaff: boolean; createdAt: string }[] }

export function AccountSupportThread() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['account', 'support', id], queryFn: () => api<{ ticket: Thread }>(`/account/support/${id}`).then((r) => r.ticket) });
  const [body, setBody] = useState('');
  const send = useMutation({
    mutationFn: () => api<{ ticket: Thread }>(`/account/support/${id}/reply`, { method: 'POST', body: { body } }),
    onSuccess: (r) => { qc.setQueryData(['account', 'support', id], r.ticket); qc.invalidateQueries({ queryKey: ['account', 'support'] }); setBody(''); toast.success('Reply sent'); },
    onError: (e) => toast.error(e.message),
  });
  if (q.isPending) return <Skeleton className="h-60" />;
  if (q.isError) return <Alert variant="error">{q.error.message}</Alert>;
  const t = q.data;
  return (
    <div className="space-y-4">
      <Link to="/account/support" className="inline-flex items-center gap-1 text-sm text-primary hover:underline"><ArrowLeft className="size-3" /> All requests</Link>
      <div>
        <h1 className="text-xl font-bold">{t.subject}</h1>
        <p className="text-sm text-muted-foreground">{t.ticketNumber}{t.order ? ` · Order ${t.order.orderNumber}` : ''} · {STATUS[t.status] ?? t.status}</p>
      </div>
      <ol className="space-y-2">
        {t.messages.map((m) => (
          <li key={m.id} className={cn('rounded-lg p-3 text-sm', m.isStaff ? 'mr-8 bg-secondary' : 'ml-8 border')}>
            <p className="whitespace-pre-line">{m.body}</p>
            <p className="mt-1 text-xs text-muted-foreground">{m.isStaff ? 'Support team' : 'You'} · {when(m.createdAt)}</p>
          </li>
        ))}
      </ol>
      {t.status === 'CLOSED' ? <Alert variant="info">This request is closed. Start a new one if you still need help.</Alert> : (
        <form onSubmit={(e) => { e.preventDefault(); if (body.trim()) send.mutate(); }} className="space-y-2">
          <label htmlFor="reply" className="text-sm font-medium">Reply</label>
          <textarea id="reply" rows={4} value={body} onChange={(e) => setBody(e.target.value)} className="w-full rounded-md border border-input bg-background p-3 text-sm" />
          <Button type="submit" loading={send.isPending} disabled={body.trim().length < 2}>Send reply</Button>
        </form>
      )}
    </div>
  );
}

interface Entitlement { id: string; title: string; sku: string; orderNumber: string; status: string; licenseKey: string | null; downloadUrl: string | null; issuedAt: string | null }

export function AccountDownloads() {
  const q = useQuery({ queryKey: ['account', 'downloads'], queryFn: () => api<{ entitlements: Entitlement[] }>('/account/downloads').then((r) => r.entitlements) });
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Downloads & licences</h1>
      {q.isPending ? <Skeleton className="h-40" /> : q.isError ? <Alert variant="error">{q.error.message}</Alert> : q.data.length === 0 ? (
        <EmptyState icon={KeyRound} title="No digital purchases yet">Software and licences you buy appear here once your payment is verified.</EmptyState>
      ) : (
        <ul className="space-y-3">
          {q.data.map((e) => (
            <li key={e.id}>
              <Card className="space-y-2 p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">{e.title}</span>
                  <Badge variant={e.status === 'ISSUED' ? 'success' : 'warning'}>{e.status === 'ISSUED' ? 'Ready' : 'Being prepared'}</Badge>
                </div>
                <p className="text-xs text-muted-foreground">Order {e.orderNumber}{e.issuedAt ? ` · issued ${when(e.issuedAt)}` : ''}</p>
                {e.licenseKey && (
                  <div className="flex items-center gap-2">
                    <code className="flex-1 break-all rounded bg-muted px-2 py-1.5 font-mono text-xs">{e.licenseKey}</code>
                    <Button size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(e.licenseKey!).then(() => toast.success('Copied'))}><Copy /> Copy</Button>
                  </div>
                )}
                {e.downloadUrl && <Button asChild size="sm"><a href={e.downloadUrl} target="_blank" rel="noopener noreferrer">Download</a></Button>}
                {e.status !== 'ISSUED' && <p className="text-xs text-muted-foreground">Our team will email you when it’s ready.</p>}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
