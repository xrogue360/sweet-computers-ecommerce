import { Cable, Cpu, HardDrive, Laptop, Monitor, Package, Printer, Smartphone, Star, Zap } from 'lucide-react';
import { optimizedImage, type ProductImageDTO, type StockStatus } from '@shared/catalog';
import { cn, formatNaira } from '@/lib/utils';

const CATEGORY_ICONS: [RegExp, React.ElementType][] = [
  [/laptop|desktop|computer|all-in|workstation|mini-pc/, Laptop],
  [/monitor|webcam|accessor|keyboard|mice|mouse|headset|bag|hub/, Monitor],
  [/ram|ssd|hdd|cpu|gpu|motherboard|component|power-suppl|case/, Cpu],
  [/network|router|switch|cable|wi-fi|modem|access-point/, Cable],
  [/office|printer|scanner|toner|ink|projector|ups/, Printer],
  [/phone|tablet|communication|mobile/, Smartphone],
  [/storage|drive/, HardDrive],
  [/power|socket|electronic/, Zap],
];

export function iconForCategory(slug: string | undefined | null): React.ElementType {
  if (!slug) return Package;
  return CATEGORY_ICONS.find(([re]) => re.test(slug))?.[1] ?? Package;
}

/** Product photo with responsive Cloudinary sizes, or branded placeholder artwork when none exists. */
export function ProductImage({
  image,
  categorySlug,
  title,
  sizes = '(min-width: 1024px) 25vw, 50vw',
  className,
  eager = false,
}: {
  image: ProductImageDTO | null;
  categorySlug?: string | null;
  title: string;
  sizes?: string;
  className?: string;
  eager?: boolean;
}) {
  if (!image) {
    const Icon = iconForCategory(categorySlug);
    return (
      <div
        role="img"
        aria-label={`${title} (no photo yet)`}
        className={cn('grid aspect-square w-full place-items-center bg-gradient-to-br from-secondary via-background to-accent', className)}
      >
        <Icon className="size-1/3 text-primary/35" strokeWidth={1.25} aria-hidden />
      </div>
    );
  }
  const widths = [240, 400, 640, 960];
  return (
    <img
      src={optimizedImage(image.url, 640)}
      srcSet={widths.map((w) => `${optimizedImage(image.url, w)} ${w}w`).join(', ')}
      sizes={sizes}
      alt={image.alt || title}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      className={cn('aspect-square w-full bg-white object-contain', className)}
    />
  );
}

export function Price({ price, compareAt, from = false, size = 'md' }: { price: string; compareAt?: string | null; from?: boolean; size?: 'md' | 'lg' }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <span className={cn('font-bold text-navy dark:text-white', size === 'lg' ? 'text-3xl' : 'text-base sm:text-lg')}>
        {from && <span className="mr-1 text-xs font-medium text-muted-foreground">From</span>}
        {formatNaira(price)}
      </span>
      {compareAt && (
        <span className={cn('text-muted-foreground line-through', size === 'lg' ? 'text-base' : 'text-xs sm:text-sm')}>
          <span className="sr-only">Was </span>
          {formatNaira(compareAt)}
        </span>
      )}
    </div>
  );
}

export function StockBadge({ stock, className }: { stock: { status: StockStatus; available: number | null }; className?: string }) {
  const map = {
    in_stock: { text: 'In stock', cls: 'text-success' },
    low_stock: { text: stock.available ? `Only ${stock.available} left` : 'Low stock', cls: 'text-amber-600 dark:text-amber-400' },
    out_of_stock: { text: 'Out of stock', cls: 'text-destructive' },
  }[stock.status];
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-xs font-medium', map.cls, className)}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {map.text}
    </span>
  );
}

export function Stars({ value, count, size = 'sm', showCount = true }: { value: number; count?: number; size?: 'sm' | 'md'; showCount?: boolean }) {
  const px = size === 'md' ? 'size-5' : 'size-3.5';
  return (
    <span className="inline-flex items-center gap-1">
      <span className="flex" role="img" aria-label={`Rated ${value.toFixed(1)} out of 5${count !== undefined ? ` from ${count} review${count === 1 ? '' : 's'}` : ''}`}>
        {[1, 2, 3, 4, 5].map((i) => {
          const fill = Math.max(0, Math.min(1, value - (i - 1)));
          return (
            <span key={i} className={cn('relative', px)} aria-hidden>
              <Star className={cn('absolute inset-0 text-muted-foreground/30', px)} fill="currentColor" strokeWidth={0} />
              <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
                <Star className={cn('text-amber-400', px)} fill="currentColor" strokeWidth={0} />
              </span>
            </span>
          );
        })}
      </span>
      {showCount && count !== undefined && <span className="text-xs text-muted-foreground">({count})</span>}
    </span>
  );
}
