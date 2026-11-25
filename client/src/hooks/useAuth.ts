import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { LoginInput, RegisterInput, SessionUser } from '@shared/schemas/auth';
import { api } from '@/lib/api';

export const meKey = ['auth', 'me'] as const;

export function useMe() {
  return useQuery({
    queryKey: meKey,
    queryFn: () => api<{ user: SessionUser | null }>('/auth/me').then((r) => r.user),
    staleTime: 60_000,
  });
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: LoginInput) => api<{ user: SessionUser }>('/auth/login', { method: 'POST', body: input }),
    onSuccess: ({ user }) => {
      qc.setQueryData(meKey, user);
      // The server merged any guest cart into the account; refetch cart and wishlist.
      qc.invalidateQueries({ queryKey: ['cart'] });
      qc.invalidateQueries({ queryKey: ['wishlist'] });
    },
  });
}

/** Registration creates an unverified account; the emailed link verifies it and signs the customer in. */
export function useRegister() {
  return useMutation({
    mutationFn: (input: RegisterInput) =>
      api<{ verificationRequired: true; email: string; emailStatus?: 'sent' | 'skipped' | 'failed' }>('/auth/register', { method: 'POST', body: input }),
  });
}

export function useResendVerification() {
  return useMutation({
    mutationFn: (email: string) => api<{ message: string }>('/auth/resend-verification', { method: 'POST', body: { email } }),
  });
}

/**
 * Signs out with a full page load to the home page. This guarantees every piece of
 * private data cached in memory is discarded, and avoids a race where an auth guard on
 * the current page (e.g. /account) reacts to the cleared user before navigation commits.
 */
export function useLogout() {
  return useMutation({
    mutationFn: () => api('/auth/logout', { method: 'POST' }),
    onSuccess: () => {
      try {
        sessionStorage.setItem('sc-flash', 'You have been signed out.');
      } catch {
        /* storage unavailable — skip the flash message */
      }
      window.location.replace('/');
    },
  });
}

/** One-shot message carried across a full page load (e.g. after sign-out). */
export function takeFlashMessage(): string | null {
  try {
    const msg = sessionStorage.getItem('sc-flash');
    if (msg) sessionStorage.removeItem('sc-flash');
    return msg;
  } catch {
    return null;
  }
}

export function hasPermission(user: SessionUser | null | undefined, perm: string) {
  return Boolean(user?.permissions.includes(perm));
}
