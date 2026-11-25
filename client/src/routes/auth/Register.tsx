import { useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { MailCheck } from 'lucide-react';
import { toast } from 'sonner';
import { registerSchema, type RegisterInput } from '@shared/schemas/auth';
import { AuthShell } from './AuthShell';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Alert } from '@/components/ui/misc';
import { safeNext } from '@/components/shared/Guards';
import { useMe, useRegister, useResendVerification } from '@/hooks/useAuth';
import { useDocumentMeta } from '@/hooks/useDocumentMeta';
import { applyServerErrors } from '@/lib/forms';

export default function Register() {
  useDocumentMeta({ title: 'Create account', noindex: true });
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const { data: me } = useMe();
  const reg = useRegister();
  const resend = useResendVerification();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const { register, handleSubmit, setError, formState: { errors } } = useForm<RegisterInput>({ resolver: zodResolver(registerSchema) });

  if (me) return <Navigate to={next} replace />;

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const r = await reg.mutateAsync(values);
      setSentTo(r.email);
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });

  if (sentTo) {
    return (
      <AuthShell title="Check your email" footer={<Link to="/login" className="font-semibold text-primary hover:underline">Back to sign in</Link>}>
        <div className="space-y-4 text-sm">
          <div className="flex items-start gap-3">
            <MailCheck className="mt-0.5 size-6 shrink-0 text-primary" aria-hidden />
            <p>
              We sent a verification link to <strong>{sentTo}</strong>. Click it to activate your account — you’ll be signed in automatically.
              The link expires in 48 hours.
            </p>
          </div>
          <p className="text-muted-foreground">Can’t find it? Check your spam or promotions folder.</p>
          <Button
            variant="outline"
            className="w-full"
            loading={resend.isPending}
            onClick={() => resend.mutate(sentTo, { onSuccess: (r) => toast.success(r.message), onError: (e) => toast.error(e.message) })}
          >
            Send the link again
          </Button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Create your account"
      subtitle="Track orders, save favourites and check out faster."
      footer={<>Already have an account? <Link to="/login" className="font-semibold text-primary hover:underline">Sign in</Link></>}
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        {formError && <Alert variant="error">{formError}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="firstName" label="First name" error={errors.firstName?.message}>
            {(a) => <Input {...a} autoComplete="given-name" {...register('firstName')} />}
          </Field>
          <Field id="lastName" label="Last name" error={errors.lastName?.message}>
            {(a) => <Input {...a} autoComplete="family-name" {...register('lastName')} />}
          </Field>
        </div>
        <Field id="email" label="Email address" error={errors.email?.message}>
          {(a) => <Input {...a} type="email" autoComplete="email" inputMode="email" {...register('email')} />}
        </Field>
        <Field id="phone" label="Phone number (optional)" error={errors.phone?.message} hint="Nigerian number, e.g. 0803 123 4567">
          {(a) => <Input {...a} type="tel" autoComplete="tel" inputMode="tel" {...register('phone')} />}
        </Field>
        <Field id="password" label="Password" error={errors.password?.message} hint="At least 8 characters, including a letter and a number.">
          {(a) => <Input {...a} type="password" autoComplete="new-password" {...register('password')} />}
        </Field>
        <Button type="submit" className="w-full" size="lg" loading={reg.isPending}>Create account</Button>
      </form>
    </AuthShell>
  );
}
