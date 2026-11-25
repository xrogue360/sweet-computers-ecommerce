import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { BellRing, Flag, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/input';
import { Alert, Card } from '@/components/ui/misc';
import { useMe } from '@/hooks/useAuth';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';

interface MyReview { review: { rating: number; title: string | null; body: string | null; status: string } | null; verifiedPurchase: boolean }

function StarInput({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const [hover, setHover] = useState(0);
  return (
    <div role="radiogroup" aria-label="Your rating" className="flex gap-1" onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${n} star${n > 1 ? 's' : ''}`}
          onMouseEnter={() => setHover(n)}
          onClick={() => onChange(n)}
          className="p-0.5"
        >
          <Star className={cn('size-7', (hover || value) >= n ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground/40')} />
        </button>
      ))}
    </div>
  );
}

/** Write or edit your review. Every submission is moderated before it appears. */
export function ReviewForm({ slug }: { slug: string }) {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const mine = useQuery({ queryKey: ['my-review', slug], queryFn: () => api<MyReview>(`/products/${encodeURIComponent(slug)}/my-review`), enabled: Boolean(me) });
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(0);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const m = useMutation({
    mutationFn: () => api<{ message: string }>(`/products/${encodeURIComponent(slug)}/reviews`, { method: 'POST', body: { rating, title, body } }),
    onSuccess: (r) => { toast.success(r.message); setOpen(false); qc.invalidateQueries({ queryKey: ['my-review', slug] }); qc.invalidateQueries({ queryKey: ['catalog'] }); },
    onError: (e) => setErrors(e instanceof ApiError && e.fields ? e.fields : { _: [e.message] }),
  });

  if (!me) {
    return (
      <Card className="p-4 text-sm">
        <Link to={`/login?next=${encodeURIComponent(`/product/${slug}`)}`} className="font-semibold text-primary hover:underline">Sign in</Link> to review this product.
      </Card>
    );
  }
  const existing = mine.data?.review;
  const start = () => {
    setErrors({});
    setRating(existing?.rating ?? 0);
    setTitle(existing?.title ?? '');
    setBody(existing?.body ?? '');
    setOpen(true);
  };
  return (
    <>
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
        <span>
          {existing
            ? existing.status === 'PENDING'
              ? 'Your review is waiting for approval.'
              : existing.status === 'REJECTED'
                ? 'Your review wasn’t published. You can edit and resubmit it.'
                : 'Thanks for your review!'
            : 'Own this product? Share your experience.'}
        </span>
        <Button size="sm" variant="outline" onClick={start}>{existing ? 'Edit your review' : 'Write a review'}</Button>
      </Card>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Write a review" className="max-w-lg">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); setErrors({}); m.mutate(); }} noValidate>
            <h2 className="text-lg font-semibold">{existing ? 'Edit your review' : 'Write a review'}</h2>
            {errors._ && <Alert variant="error">{errors._[0]}</Alert>}
            {mine.data && !mine.data.verifiedPurchase && <p className="text-xs text-muted-foreground">We couldn’t find a paid order for this product on your account, so your review won’t carry the “Verified purchase” badge.</p>}
            <div>
              <StarInput value={rating} onChange={setRating} />
              {errors.rating && <p role="alert" className="text-sm text-destructive">{errors.rating[0]}</p>}
            </div>
            <Field id="rv-title" label="Headline (optional)" error={errors.title?.[0]}>{(a) => <Input {...a} maxLength={150} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
            <Field id="rv-body" label="Your review" error={errors.body?.[0]}>
              {(a) => <textarea {...a} rows={5} maxLength={3000} value={body} onChange={(e) => setBody(e.target.value)} className="w-full rounded-md border border-input bg-background p-3 text-sm" />}
            </Field>
            <p className="text-xs text-muted-foreground">Reviews are checked by our team before they appear.</p>
            <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" loading={m.isPending}>Submit review</Button></div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function ReportReviewButton({ reviewId }: { reviewId: string }) {
  const { data: me } = useMe();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const m = useMutation({
    mutationFn: () => api<{ message: string }>(`/reviews/${reviewId}/report`, { method: 'POST', body: { reason } }),
    onSuccess: (r) => { toast.success(r.message); setOpen(false); },
    onError: (e) => toast.error(e.message),
  });
  if (!me) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-destructive"><Flag className="size-3" /> Report</button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Report review" className="max-w-md">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
            <h2 className="text-lg font-semibold">Report this review</h2>
            <Field id={`rep-${reviewId}`} label="What’s wrong with it?">{(a) => <textarea {...a} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded-md border border-input bg-background p-3 text-sm" />}</Field>
            <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" loading={m.isPending} disabled={reason.trim().length < 5}>Report</Button></div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** "Email me when it’s back" for out-of-stock products/variants. */
export function StockAlertForm({ productId, variantId }: { productId: string; variantId?: string | null }) {
  const { data: me } = useMe();
  const [email, setEmail] = useState(me?.email ?? '');
  const m = useMutation({ mutationFn: () => api<{ message: string }>('/stock-alerts', { method: 'POST', body: { email, productId, variantId: variantId ?? null } }) });
  if (m.isSuccess) return <Alert variant="success">{m.data.message}</Alert>;
  return (
    <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
      <p className="flex items-center gap-2 text-sm font-medium"><BellRing className="size-4 text-primary" /> Get an email when it’s back in stock</p>
      <div className="flex gap-2">
        <Input type="email" aria-label="Email for stock alert" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} className="h-10" />
        <Button type="submit" variant="outline" loading={m.isPending}>Notify me</Button>
      </div>
      {m.isError && <p role="alert" className="text-sm text-destructive">{m.error.message}</p>}
    </form>
  );
}
