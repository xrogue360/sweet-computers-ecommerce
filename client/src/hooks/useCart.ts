import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import type { AddItemInput, CartDTO } from '@shared/cart';
import { api } from '@/lib/api';
import { useMe } from './useAuth';

export const cartKey = ['cart'] as const;
export const wishlistKey = ['wishlist'] as const;

export function useCart() {
  return useQuery({ queryKey: cartKey, queryFn: () => api<{ cart: CartDTO }>('/cart').then((r) => r.cart), staleTime: 15_000 });
}

/** All cart mutations return the fresh authoritative cart, which replaces the cached one. */
function useCartMutation<V>(fn: (v: V) => Promise<{ cart: CartDTO }>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: ({ cart }) => qc.setQueryData(cartKey, cart),
  });
}

export function useAddToCart() {
  const navigate = useNavigate();
  const m = useCartMutation((v: AddItemInput) => api<{ cart: CartDTO; capped: boolean }>('/cart/items', { method: 'POST', body: v }));
  return {
    ...m,
    add: (v: AddItemInput, opts: { title: string; buyNow?: boolean }) =>
      m.mutate(v, {
        onSuccess: (r) => {
          if (opts.buyNow) {
            navigate('/checkout');
            return;
          }
          const capped = (r as { capped?: boolean }).capped;
          toast.success(capped ? `Added — limited to the quantity in stock` : `Added to cart`, {
            description: opts.title,
            action: { label: 'View cart', onClick: () => navigate('/cart') },
          });
        },
        onError: (e) => toast.error(e.message),
      }),
  };
}

export const useUpdateCartItem = () =>
  useCartMutation(({ id, ...body }: { id: string; quantity?: number; savedForLater?: boolean }) =>
    api<{ cart: CartDTO }>(`/cart/items/${id}`, { method: 'PATCH', body }),
  );

export const useRemoveCartItem = () => useCartMutation((id: string) => api<{ cart: CartDTO }>(`/cart/items/${id}`, { method: 'DELETE' }));

export const useApplyCoupon = () => useCartMutation((code: string) => api<{ cart: CartDTO }>('/cart/coupon', { method: 'POST', body: { code } }));

export const useRemoveCoupon = () => useCartMutation(() => api<{ cart: CartDTO }>('/cart/coupon', { method: 'DELETE' }));

// ── Wishlist ──

export function useWishlistIds() {
  const { data: me } = useMe();
  return useQuery({
    queryKey: wishlistKey,
    queryFn: () => api<{ productIds: string[] }>('/wishlist').then((r) => r.productIds),
    enabled: Boolean(me),
    staleTime: 60_000,
  });
}

export function useToggleWishlist() {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const navigate = useNavigate();
  const ids = useWishlistIds().data ?? [];
  const m = useMutation({
    mutationFn: ({ productId, on }: { productId: string; on: boolean }) =>
      on ? api('/wishlist', { method: 'POST', body: { productId } }) : api(`/wishlist/${productId}`, { method: 'DELETE' }),
    onMutate: async ({ productId, on }) => {
      await qc.cancelQueries({ queryKey: wishlistKey });
      const prev = qc.getQueryData<string[]>(wishlistKey) ?? [];
      qc.setQueryData(wishlistKey, on ? [productId, ...prev.filter((x) => x !== productId)] : prev.filter((x) => x !== productId));
      return { prev };
    },
    onError: (e, _v, c) => {
      qc.setQueryData(wishlistKey, c?.prev);
      toast.error(e.message);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['account', 'wishlist'] }),
  });
  return {
    has: (id: string) => ids.includes(id),
    toggle: (productId: string, title: string) => {
      if (me === undefined) return; // session still loading — don't send a signed-in customer to the login page
      if (!me) {
        toast.info('Sign in to save items to your wishlist.');
        navigate(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
        return;
      }
      const on = !ids.includes(productId);
      m.mutate({ productId, on }, { onSuccess: () => toast.success(on ? 'Saved to wishlist' : 'Removed from wishlist', { description: title }) });
    },
  };
}
