import { Heart, Minus, Plus, ShoppingCart } from 'lucide-react';
import { Button, type ButtonProps } from '@/components/ui/button';
import { useAddToCart, useToggleWishlist } from '@/hooks/useCart';
import { cn } from '@/lib/utils';

export function QuantityStepper({
  value,
  onChange,
  max,
  min = 1,
  disabled,
  label = 'Quantity',
  size = 'md',
}: {
  value: number;
  onChange: (n: number) => void;
  max: number;
  min?: number;
  disabled?: boolean;
  label?: string;
  size?: 'sm' | 'md';
}) {
  const h = size === 'sm' ? 'h-9' : 'h-11';
  return (
    <div className={cn('inline-flex items-center rounded-lg border bg-background', h)} role="group" aria-label={label}>
      <button
        type="button"
        className={cn('grid place-items-center px-2.5 disabled:opacity-40', h)}
        onClick={() => onChange(Math.max(min, value - 1))}
        disabled={disabled || value <= min}
        aria-label="Decrease quantity"
      >
        <Minus className="size-4" />
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n)) onChange(Math.min(Math.max(min, Math.round(n)), Math.max(min, max)));
        }}
        className="w-10 bg-transparent text-center text-sm font-semibold outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      <button
        type="button"
        className={cn('grid place-items-center px-2.5 disabled:opacity-40', h)}
        onClick={() => onChange(Math.min(max, value + 1))}
        disabled={disabled || value >= max}
        aria-label="Increase quantity"
      >
        <Plus className="size-4" />
      </button>
    </div>
  );
}

export function AddToCartButton({
  productId,
  variantId,
  quantity = 1,
  title,
  disabled,
  buyNow = false,
  children,
  ...props
}: Omit<ButtonProps, 'onClick'> & { productId: string; variantId?: string | null; quantity?: number; title: string; buyNow?: boolean }) {
  const add = useAddToCart();
  return (
    <Button
      {...props}
      disabled={disabled}
      loading={add.isPending}
      onClick={() => add.add({ productId, variantId: variantId ?? null, quantity }, { title, buyNow })}
    >
      {children ?? (
        <>
          <ShoppingCart /> Add to cart
        </>
      )}
    </Button>
  );
}

export function WishlistButton({ productId, title, className, withLabel = false }: { productId: string; title: string; className?: string; withLabel?: boolean }) {
  const w = useToggleWishlist();
  const on = w.has(productId);
  return (
    <button
      type="button"
      onClick={() => w.toggle(productId, title)}
      aria-pressed={on}
      aria-label={on ? `Remove ${title} from wishlist` : `Save ${title} to wishlist`}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-full border bg-background/95 shadow-sm transition-colors hover:text-rose-500',
        withLabel ? 'h-9 px-3 text-sm font-medium' : 'size-9',
        on && 'border-rose-300 text-rose-500',
        className,
      )}
    >
      <Heart className="size-4" fill={on ? 'currentColor' : 'none'} />
      {withLabel && (on ? 'Saved' : 'Wishlist')}
    </button>
  );
}
