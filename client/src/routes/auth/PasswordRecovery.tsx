import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { forgotPasswordSchema, passwordSchema, type ForgotPasswordInput, type SessionUser } from '@shared/schemas/auth';
import { AuthShell } from './AuthShell';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Alert } from '@/components/ui/misc';
import { api } from '@/lib/api';
import { applyServerErrors } from '@/lib/forms';
import { useDocumentMeta } from '@/hooks/useDocumentMeta';
import { meKey } from '@/hooks/useAuth';

export function ForgotPassword() {
  useDocumentMeta({ title: 'Reset password', noindex: true });
  const [message, setMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const m = useMutation({ mutationFn: (v: ForgotPasswordInput) => api<{ message: string }>('/auth/forgot-password', { method: 'POST', body: v }) });
  const { register, handleSubmit, setError, formState: { errors } } = useForm<ForgotPasswordInput>({ resolver: zodResolver(forgotPasswordSchema) });

  const onSubmit = handleSubmit(async (v) => {
    setFormError(null);
    try {
      setMessage((await m.mutateAsync(v)).message);
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });

  return (
    <AuthShell title="Forgot your password?" subtitle="Enter your email and we'll send you a link to choose a new one." footer={<Link to="/login" className="font-semibold text-primary hover:underline">Back to sign in</Link>}>
      {message ? (
        <Alert variant="success" title="Check your inbox">{message} The link expires in 1 hour.</Alert>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          {formError && <Alert variant="error">{formError}</Alert>}
          <Field id="email" label="Email address" error={errors.email?.message}>
            {(a) => <Input {...a} type="email" autoComplete="email" {...register('email')} />}
          </Field>
          <Button type="submit" className="w-full" size="lg" loading={m.isPending}>Send reset link</Button>
        </form>
      )}
    </AuthShell>
  );
}

const resetForm = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Passwords do not match' });
type ResetForm = z.infer<typeof resetForm>;

export function ResetPassword() {
  useDocumentMeta({ title: 'Choose a new password', noindex: true });
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const qc = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: (password: string) => api('/auth/reset-password', { method: 'POST', body: { token, password } }),
    onSuccess: () => qc.setQueryData(meKey, null),
  });
  const { register, handleSubmit, setError, formState: { errors } } = useForm<ResetForm>({ resolver: zodResolver(resetForm) });

  const onSubmit = handleSubmit(async (v) => {
    setFormError(null);
    try {
      await m.mutateAsync(v.password);
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });

  if (!token) {
    return (
      <AuthShell title="Invalid reset link">
        <Alert variant="error">This link is missing its token. Please request a new reset email.</Alert>
        <Button asChild className="mt-4 w-full"><Link to="/forgot-password">Request a new link</Link></Button>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Choose a new password" subtitle="For your security, you'll be signed out of all devices.">
      {m.isSuccess ? (
        <>
          <Alert variant="success" title="Password updated">You can now sign in with your new password.</Alert>
          <Button asChild className="mt-4 w-full"><Link to="/login">Sign in</Link></Button>
        </>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          {formError && <Alert variant="error">{formError}</Alert>}
          <Field id="password" label="New password" error={errors.password?.message} hint="At least 8 characters, including a letter and a number.">
            {(a) => <Input {...a} type="password" autoComplete="new-password" {...register('password')} />}
          </Field>
          <Field id="confirm" label="Confirm new password" error={errors.confirm?.message}>
            {(a) => <Input {...a} type="password" autoComplete="new-password" {...register('confirm')} />}
          </Field>
          <Button type="submit" className="w-full" size="lg" loading={m.isPending}>Update password</Button>
        </form>
      )}
    </AuthShell>
  );
}

export function VerifyEmail() {
  useDocumentMeta({ title: 'Verify email', noindex: true });
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const qc = useQueryClient();
  const sent = useRef(false);
  const m = useMutation({
    mutationFn: () => api<{ user: SessionUser }>('/auth/verify-email', { method: 'POST', body: { token } }),
    onSuccess: ({ user }) => {
      // The link signs the customer in; refresh cart/wishlist (a guest cart is merged).
      qc.setQueryData(meKey, user);
      qc.invalidateQueries({ queryKey: ['cart'] });
      qc.invalidateQueries({ queryKey: ['wishlist'] });
    },
  });

  useEffect(() => {
    // Guard against React StrictMode double-invocation consuming the single-use token twice.
    if (token && !sent.current) {
      sent.current = true;
      m.mutate();
    }
  }, [token, m]);

  return (
    <AuthShell title="Email verification">
      {!token && <Alert variant="error">This verification link is incomplete.</Alert>}
      {m.isPending && <p className="text-sm text-muted-foreground" role="status">Verifying your email…</p>}
      {m.isSuccess && (
        <>
          <Alert variant="success" title="Email verified — you’re signed in">Welcome, {m.data.user.firstName}! Your account is ready.</Alert>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            <Button asChild><Link to="/">Continue shopping</Link></Button>
            <Button asChild variant="outline"><Link to="/account">My account</Link></Button>
          </div>
        </>
      )}
      {m.isError && (
        <>
          <Alert variant="error">{m.error.message}</Alert>
          <p className="mt-3 text-sm text-muted-foreground">Sign in with your email and password and we’ll send you a fresh link.</p>
          <Button asChild variant="outline" className="mt-4 w-full"><Link to="/login">Sign in</Link></Button>
        </>
      )}
    </AuthShell>
  );
}
