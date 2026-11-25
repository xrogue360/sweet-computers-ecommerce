import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { Mail } from 'lucide-react';
import { z } from 'zod';
import { newsletterSchema } from '@shared/catalog';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';

const formSchema = newsletterSchema.pick({ email: true });
type Form = z.input<typeof formSchema>;

export function Newsletter({ title, source = 'home', compact = false }: { title?: string; source?: string; compact?: boolean }) {
  const [done, setDone] = useState<string | null>(null);
  const m = useMutation({ mutationFn: (email: string) => api<{ message: string }>('/newsletter', { method: 'POST', body: { email, source } }) });
  const { register, handleSubmit, formState: { errors } } = useForm<Form>({ resolver: zodResolver(formSchema) });
  const onSubmit = handleSubmit(async ({ email }) => setDone((await m.mutateAsync(email)).message));
  const id = `newsletter-${source}`;

  const form = done ? (
    <p role="status" className="font-medium">{done}</p>
  ) : (
    <form onSubmit={onSubmit} noValidate className="flex w-full max-w-md flex-col gap-2 sm:flex-row">
      <label htmlFor={id} className="sr-only">Newsletter email</label>
      <div className="flex-1">
        <input
          id={id}
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          aria-invalid={Boolean(errors.email)}
          aria-describedby={errors.email ? `${id}-err` : undefined}
          className="h-11 w-full rounded-md border border-white/20 bg-white/10 px-3 text-white placeholder:text-white/50 focus:outline-none focus:ring-2 focus:ring-cyan"
          {...register('email')}
        />
        {errors.email && <p id={`${id}-err`} className="mt-1 text-xs text-red-300">{errors.email.message}</p>}
      </div>
      <Button type="submit" variant="onDark" size="lg" loading={m.isPending}>Subscribe</Button>
      {m.isError && <p className="text-xs text-red-300" role="alert">{m.error.message}</p>}
    </form>
  );

  if (compact) return form;
  return (
    <section className="mx-auto max-w-7xl px-4 py-10">
      <div className="flex flex-col items-start gap-6 rounded-2xl bg-gradient-to-br from-navy to-navy-2 p-6 text-white sm:p-10 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-white/10"><Mail className="size-6 text-cyan" /></span>
          <div>
            <h2 className="text-xl font-bold sm:text-2xl">{title ?? 'Stay in the loop'}</h2>
            <p className="mt-1 text-white/70">New arrivals, restocks and offers — straight to your inbox. Unsubscribe any time.</p>
          </div>
        </div>
        {form}
      </div>
    </section>
  );
}
