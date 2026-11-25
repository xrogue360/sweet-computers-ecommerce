import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ChevronDown, Clock, HelpCircle, Mail, MapPin, MessageCircle, Phone } from 'lucide-react';
import { ticketCreateSchema, type TicketCreateInput } from '@shared/engage';
import { Breadcrumbs } from '@/components/shared/Breadcrumbs';
import { Markdown } from '@/components/shared/Markdown';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Alert, Card, EmptyState, Skeleton } from '@/components/ui/misc';
import { useMe } from '@/hooks/useAuth';
import { useSettings } from '@/hooks/useStore';
import { useDocumentMeta } from '@/hooks/useDocumentMeta';
import { api, ApiError } from '@/lib/api';
import { applyServerErrors } from '@/lib/forms';
import { whatsappLink } from '@/lib/utils';
import NotFound from './NotFound';

/** Support form used on /contact and in the account area. */
export function SupportForm({ compact = false, onDone }: { compact?: boolean; onDone?: () => void }) {
  const { data: me } = useMe();
  const [params] = useSearchParams();
  const [done, setDone] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const m = useMutation({ mutationFn: (v: TicketCreateInput) => api<{ ticketNumber: string }>('/support/tickets', { method: 'POST', body: v }) });
  const { register, handleSubmit, setError, formState: { errors } } = useForm<TicketCreateInput>({
    resolver: zodResolver(ticketCreateSchema),
    defaultValues: { name: me ? `${me.firstName} ${me.lastName}` : '', email: me?.email ?? '', phone: me?.phone ?? '', orderNumber: params.get('order') ?? '' },
  });
  const onSubmit = handleSubmit(async (v) => {
    setFormError(null);
    try {
      const r = await m.mutateAsync(v);
      setDone(r.ticketNumber);
      onDone?.();
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });
  if (done) {
    return (
      <Alert variant="success" title="Message received">
        Your reference is <strong>{done}</strong>. We’ll reply by email{me ? ' — you can also follow the conversation in your account' : ''}.
      </Alert>
    );
  }
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {formError && <Alert variant="error">{formError}</Alert>}
      <div className={compact ? 'space-y-4' : 'grid gap-4 sm:grid-cols-2'}>
        <Field id="t-name" label="Your name" error={errors.name?.message}>{(a) => <Input {...a} autoComplete="name" {...register('name')} />}</Field>
        <Field id="t-email" label="Email address" error={errors.email?.message}>{(a) => <Input {...a} type="email" autoComplete="email" readOnly={Boolean(me)} {...register('email')} />}</Field>
        <Field id="t-phone" label="Phone (optional)" error={errors.phone?.message}>{(a) => <Input {...a} type="tel" autoComplete="tel" {...register('phone')} />}</Field>
        <Field id="t-order" label="Order number (optional)" error={errors.orderNumber?.message} hint="If your question is about an order">{(a) => <Input {...a} {...register('orderNumber')} />}</Field>
      </div>
      <Field id="t-subject" label="Subject" error={errors.subject?.message}>{(a) => <Input {...a} {...register('subject')} />}</Field>
      <Field id="t-msg" label="Message" error={errors.message?.message}>{(a) => <textarea {...a} rows={6} className="w-full rounded-md border border-input bg-background p-3 text-sm" {...register('message')} />}</Field>
      {/* Honeypot field: hidden from people, filled by bots. */}
      <input type="text" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" {...register('website')} />
      <Button type="submit" size="lg" loading={m.isPending}>Send message</Button>
    </form>
  );
}

export function Contact() {
  useDocumentMeta({ title: 'Contact us' });
  const { data: s } = useSettings();
  const wa = s?.['contact.whatsapp'] ? whatsappLink(s['contact.whatsapp']) : null;
  const rows = [
    s?.['contact.phone'] && { icon: Phone, label: 'Phone', value: <a href={`tel:${s['contact.phone'].replace(/\s/g, '')}`} className="hover:text-primary">{s['contact.phone']}</a> },
    wa && { icon: MessageCircle, label: 'WhatsApp', value: <a href={wa} target="_blank" rel="noopener noreferrer" className="font-medium text-primary hover:underline">Chat with us on WhatsApp</a> },
    s?.['contact.email'] && { icon: Mail, label: 'Email', value: <a href={`mailto:${s['contact.email']}`} className="hover:text-primary">{s['contact.email']}</a> },
    s?.['contact.address'] && { icon: MapPin, label: 'Address', value: <span className="whitespace-pre-line">{s['contact.address']}</span> },
    s?.['contact.businessHours'] && { icon: Clock, label: 'Hours', value: s['contact.businessHours'] },
  ].filter(Boolean) as { icon: React.ElementType; label: string; value: React.ReactNode }[];
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <Breadcrumbs items={[{ name: 'Contact us' }]} />
      <h1 className="mt-3 text-3xl font-bold text-navy dark:text-white">Contact us</h1>
      <p className="mt-1 text-muted-foreground">Questions about a product, an order or delivery? Send us a message. You may find a quick answer in our <Link to="/faq" className="font-medium text-primary hover:underline">FAQ</Link>.</p>
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card className="p-5 sm:p-6"><SupportForm /></Card>
        <aside>
          <Card className="space-y-4 p-5 text-sm">
            <h2 className="font-semibold">Other ways to reach us</h2>
            {rows.length ? (
              <ul className="space-y-3">
                {rows.map((r) => (
                  <li key={r.label} className="flex gap-3"><r.icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden /><span><span className="block text-xs text-muted-foreground">{r.label}</span>{r.value}</span></li>
                ))}
              </ul>
            ) : <p className="text-muted-foreground">Our contact details will appear here soon. Use the form and we’ll reply by email.</p>}
          </Card>
        </aside>
      </div>
    </div>
  );
}

export function Faq() {
  useDocumentMeta({ title: 'Frequently asked questions' });
  const q = useQuery({ queryKey: ['public', 'faq'], queryFn: () => api<{ items: { id: string; question: string; answer: string; category: string | null }[] }>('/faq').then((r) => r.items) });
  const groups = new Map<string, NonNullable<typeof q.data>>();
  for (const it of q.data ?? []) {
    const g = it.category ?? 'General';
    groups.set(g, [...(groups.get(g) ?? []), it]);
  }
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <Breadcrumbs items={[{ name: 'FAQ' }]} />
      <h1 className="mt-3 text-3xl font-bold text-navy dark:text-white">Frequently asked questions</h1>
      {q.isPending ? <Skeleton className="mt-6 h-60" /> : q.isError ? <Alert variant="error" className="mt-6">{q.error.message}</Alert> : !q.data.length ? (
        <div className="mt-6"><EmptyState icon={HelpCircle} title="No questions answered here yet">Can’t find what you need? <Link to="/contact" className="font-medium text-primary hover:underline">Contact us</Link>.</EmptyState></div>
      ) : (
        <div className="mt-6 space-y-8">
          {[...groups].map(([g, items]) => (
            <section key={g} aria-labelledby={`faq-${g}`}>
              {groups.size > 1 && <h2 id={`faq-${g}`} className="mb-3 text-lg font-semibold">{g}</h2>}
              <div className="divide-y rounded-xl border">
                {items.map((it) => (
                  <details key={it.id} className="group p-4">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-medium">
                      {it.question}
                      <ChevronDown className="size-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
                    </summary>
                    <div className="mt-3 text-sm text-muted-foreground"><Markdown source={it.answer} className="space-y-2" /></div>
                  </details>
                ))}
              </div>
            </section>
          ))}
          <p className="text-sm text-muted-foreground">Still need help? <Link to="/contact" className="font-medium text-primary hover:underline">Contact us</Link>.</p>
        </div>
      )}
    </div>
  );
}

export function CmsPage() {
  const { slug = '' } = useParams();
  const q = useQuery({ queryKey: ['public', 'page', slug], queryFn: () => api<{ page: { title: string; body: string; seoTitle: string | null; seoDescription: string | null; updatedAt: string } }>(`/pages/${encodeURIComponent(slug)}`).then((r) => r.page) });
  useDocumentMeta({ title: q.data?.seoTitle || q.data?.title, description: q.data?.seoDescription ?? undefined });
  if (q.error instanceof ApiError && q.error.status === 404) return <NotFound />;
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      {q.isPending ? <Skeleton className="h-96" /> : q.isError ? <Alert variant="error">{q.error.message}</Alert> : (
        <article>
          <Breadcrumbs items={[{ name: q.data.title }]} />
          <h1 className="mt-3 text-3xl font-bold text-navy dark:text-white">{q.data.title}</h1>
          <p className="mt-1 text-xs text-muted-foreground">Last updated {new Date(q.data.updatedAt).toLocaleDateString('en-NG', { dateStyle: 'long' })}</p>
          <div className="mt-6"><Markdown source={q.data.body} /></div>
        </article>
      )}
    </div>
  );
}

export function Unsubscribe() {
  const [params] = useSearchParams();
  const email = params.get('email') ?? '';
  const token = params.get('token') ?? '';
  const sent = useRef(false);
  const m = useMutation({ mutationFn: () => api('/newsletter/unsubscribe', { method: 'POST', body: { email, token } }) });
  useDocumentMeta({ title: 'Unsubscribe', noindex: true });
  useEffect(() => {
    if (email && token && !sent.current) {
      sent.current = true;
      m.mutate();
    }
  }, [email, token, m]);
  return (
    <div className="mx-auto max-w-md px-4 py-16 text-center">
      <h1 className="text-2xl font-bold">Newsletter</h1>
      <div className="mt-4">
        {!email || !token ? <Alert variant="error">This unsubscribe link is incomplete.</Alert>
          : m.isPending ? <p role="status">Unsubscribing…</p>
            : m.isError ? <Alert variant="error">{m.error.message}</Alert>
              : m.isSuccess ? <Alert variant="success" title="You’re unsubscribed">{email} won’t receive newsletter emails any more.</Alert> : null}
      </div>
      <Button asChild variant="outline" className="mt-6"><Link to="/">Back to the store</Link></Button>
    </div>
  );
}
