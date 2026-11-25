import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'sonner';
import { loginSchema, type LoginInput } from '@shared/schemas/auth';
import { AuthShell } from './AuthShell';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Alert } from '@/components/ui/misc';
import { safeNext } from '@/components/shared/Guards';
import { useLogin, useMe } from '@/hooks/useAuth';
import { ApiError } from '@/lib/api';
import { useDocumentMeta } from '@/hooks/useDocumentMeta';
import { applyServerErrors } from '@/lib/forms';

export default function Login() {
  useDocumentMeta({ title: 'Sign in', noindex: true });
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const navigate = useNavigate();
  const { data: me } = useMe();
  const login = useLogin();
  const [formError, setFormError] = useState<string | null>(null);
  const [unverified, setUnverified] = useState<string | null>(null);
  const { register, handleSubmit, setError, formState: { errors } } = useForm<LoginInput>({ resolver: zodResolver(loginSchema) });

  if (me) return <Navigate to={next} replace />;

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    setUnverified(null);
    try {
      const { user } = await login.mutateAsync(values);
      toast.success(`Welcome back, ${user.firstName}!`);
      navigate(next, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'EMAIL_NOT_VERIFIED') setUnverified(err.message);
      else setFormError(applyServerErrors(err, setError));
    }
  });

  return (
    <AuthShell
      title="Sign in"
      subtitle="Access your orders, wishlist and faster checkout."
      footer={<>New here? <Link to={`/register${params.get('next') ? `?next=${encodeURIComponent(next)}` : ''}`} className="font-semibold text-primary hover:underline">Create an account</Link></>}
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        {formError && <Alert variant="error">{formError}</Alert>}
        {unverified && <Alert variant="info" title="Verify your email to continue">{unverified} Check your inbox (and spam folder), then click the link.</Alert>}
        <Field id="email" label="Email address" error={errors.email?.message}>
          {(a) => <Input {...a} type="email" autoComplete="email" inputMode="email" {...register('email')} />}
        </Field>
        <Field id="password" label="Password" error={errors.password?.message}>
          {(a) => <Input {...a} type="password" autoComplete="current-password" {...register('password')} />}
        </Field>
        <div className="flex justify-end">
          <Link to="/forgot-password" className="text-sm font-medium text-primary hover:underline">Forgot password?</Link>
        </div>
        <Button type="submit" className="w-full" size="lg" loading={login.isPending}>Sign in</Button>
      </form>
    </AuthShell>
  );
}
