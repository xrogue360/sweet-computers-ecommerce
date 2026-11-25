import { useState } from 'react';
import { NavLink, Outlet } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { z } from 'zod';
import { Heart, KeyRound, LayoutGrid, LifeBuoy, MailCheck, MapPin, Package, Star, UserRound, Lock } from 'lucide-react';
import { passwordSchema, updateProfileSchema, type SessionUser, type UpdateProfileInput } from '@shared/schemas/auth';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Alert, Badge, Card } from '@/components/ui/misc';
import { meKey, useMe } from '@/hooks/useAuth';
import { useDocumentMeta } from '@/hooks/useDocumentMeta';
import { api } from '@/lib/api';
import { applyServerErrors } from '@/lib/forms';
import { cn } from '@/lib/utils';

const NAV = [
  { to: '/account', label: 'Overview', icon: LayoutGrid, end: true },
  { to: '/account/orders', label: 'Orders', icon: Package },
  { to: '/account/wishlist', label: 'Wishlist', icon: Heart },
  { to: '/account/addresses', label: 'Addresses', icon: MapPin },
  { to: '/account/downloads', label: 'Downloads & licences', icon: KeyRound },
  { to: '/account/reviews', label: 'Reviews', icon: Star },
  { to: '/account/support', label: 'Support', icon: LifeBuoy },
  { to: '/account/profile', label: 'Profile', icon: UserRound },
  { to: '/account/security', label: 'Password & security', icon: Lock },
];

export function AccountLayout() {
  useDocumentMeta({ title: 'My account', noindex: true });
  return (
    <div className="mx-auto grid max-w-6xl grid-cols-1 gap-6 px-4 py-8 md:grid-cols-[220px_minmax(0,1fr)]">
      <nav aria-label="Account" className="min-w-0">
        <ul className="flex gap-1 overflow-x-auto md:flex-col">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <li key={to} className="shrink-0">
              <NavLink
                to={to}
                end={end}
                className={({ isActive }) =>
                  cn('flex items-center gap-2 rounded-md px-3 py-2.5 text-sm font-medium hover:bg-muted', isActive && 'bg-secondary text-primary')
                }
              >
                <Icon className="size-4" aria-hidden /> {label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <section>
        <Outlet />
      </section>
    </div>
  );
}

function VerifyBanner({ user }: { user: SessionUser }) {
  const resend = useMutation({ mutationFn: () => api<{ message: string }>('/auth/resend-verification', { method: 'POST', body: { email: user.email } }) });
  if (user.emailVerified) return null;
  return (
    <Alert variant="info" title="Please verify your email">
      We sent a link to <strong>{user.email}</strong>.{' '}
      {resend.isSuccess ? (
        <span>A new link is on its way.</span>
      ) : (
        <button type="button" className="font-semibold text-primary underline-offset-2 hover:underline disabled:opacity-50" disabled={resend.isPending} onClick={() => resend.mutate(undefined, { onError: (e) => toast.error(e.message) })}>
          Resend verification email
        </button>
      )}
    </Alert>
  );
}

export function AccountOverview() {
  const { data: user } = useMe();
  if (!user) return null;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-navy dark:text-white">Hello, {user.firstName}</h1>
        <p className="text-muted-foreground">Manage your profile and security settings.</p>
      </div>
      <VerifyBanner user={user} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Card className="p-5">
          <h2 className="text-sm font-semibold text-muted-foreground">Account details</h2>
          <p className="mt-2 font-semibold">{user.firstName} {user.lastName}</p>
          <p className="text-sm">{user.email}</p>
          {user.phone && <p className="text-sm">{user.phone}</p>}
          <div className="mt-3">
            {user.emailVerified ? (
              <Badge variant="success"><MailCheck className="mr-1 size-3" /> Email verified</Badge>
            ) : (
              <Badge variant="warning">Email not verified</Badge>
            )}
          </div>
        </Card>
        {user.role && (
          <Card className="p-5">
            <h2 className="text-sm font-semibold text-muted-foreground">Staff access</h2>
            <p className="mt-2 font-semibold">{user.role.name}</p>
            <Button asChild size="sm" variant="navy" className="mt-3">
              <NavLink to="/admin">Open admin dashboard</NavLink>
            </Button>
          </Card>
        )}
      </div>
    </div>
  );
}

export function AccountProfile() {
  const { data: user } = useMe();
  const qc = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: (v: UpdateProfileInput) => api<{ user: SessionUser }>('/account/profile', { method: 'PATCH', body: v }),
    onSuccess: ({ user }) => qc.setQueryData(meKey, user),
  });
  const { register, handleSubmit, setError, formState: { errors, isDirty } } = useForm<UpdateProfileInput>({
    resolver: zodResolver(updateProfileSchema),
    values: user ? { firstName: user.firstName, lastName: user.lastName, phone: user.phone ?? '' } : undefined,
  });
  const onSubmit = handleSubmit(async (v) => {
    setFormError(null);
    try {
      await m.mutateAsync(v);
      toast.success('Profile updated');
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });
  return (
    <Card className="p-6">
      <h1 className="text-xl font-bold">Profile</h1>
      <p className="text-sm text-muted-foreground">Your email is {user?.email}.</p>
      <form onSubmit={onSubmit} noValidate className="mt-6 max-w-lg space-y-4">
        {formError && <Alert variant="error">{formError}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="firstName" label="First name" error={errors.firstName?.message}>
            {(a) => <Input {...a} autoComplete="given-name" {...register('firstName')} />}
          </Field>
          <Field id="lastName" label="Last name" error={errors.lastName?.message}>
            {(a) => <Input {...a} autoComplete="family-name" {...register('lastName')} />}
          </Field>
        </div>
        <Field id="phone" label="Phone number" error={errors.phone?.message}>
          {(a) => <Input {...a} type="tel" autoComplete="tel" {...register('phone')} />}
        </Field>
        <Button type="submit" loading={m.isPending} disabled={!isDirty}>Save changes</Button>
      </form>
    </Card>
  );
}

const changePwForm = z
  .object({ currentPassword: z.string().min(1, 'Current password is required'), newPassword: passwordSchema, confirm: z.string() })
  .refine((v) => v.newPassword === v.confirm, { path: ['confirm'], message: 'Passwords do not match' });
type ChangePwForm = z.infer<typeof changePwForm>;

export function AccountSecurity() {
  const [formError, setFormError] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: (v: { currentPassword: string; newPassword: string }) => api('/account/change-password', { method: 'POST', body: v }),
  });
  const { register, handleSubmit, setError, reset, formState: { errors } } = useForm<ChangePwForm>({ resolver: zodResolver(changePwForm) });
  const onSubmit = handleSubmit(async ({ currentPassword, newPassword }) => {
    setFormError(null);
    try {
      await m.mutateAsync({ currentPassword, newPassword });
      reset();
      toast.success('Password changed. Other devices have been signed out.');
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });
  return (
    <Card className="p-6">
      <h1 className="text-xl font-bold">Password & security</h1>
      <p className="text-sm text-muted-foreground">Changing your password signs you out on all other devices.</p>
      <form onSubmit={onSubmit} noValidate className="mt-6 max-w-lg space-y-4">
        {formError && <Alert variant="error">{formError}</Alert>}
        <Field id="currentPassword" label="Current password" error={errors.currentPassword?.message}>
          {(a) => <Input {...a} type="password" autoComplete="current-password" {...register('currentPassword')} />}
        </Field>
        <Field id="newPassword" label="New password" error={errors.newPassword?.message} hint="At least 8 characters, including a letter and a number.">
          {(a) => <Input {...a} type="password" autoComplete="new-password" {...register('newPassword')} />}
        </Field>
        <Field id="confirm" label="Confirm new password" error={errors.confirm?.message}>
          {(a) => <Input {...a} type="password" autoComplete="new-password" {...register('confirm')} />}
        </Field>
        <Button type="submit" loading={m.isPending}>Change password</Button>
      </form>
    </Card>
  );
}
