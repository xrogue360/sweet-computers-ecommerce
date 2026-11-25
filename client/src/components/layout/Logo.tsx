import { Link } from 'react-router';
import { useSettings } from '@/hooks/useStore';
import { cn } from '@/lib/utils';

/** Admin-configurable logo; falls back to a wordmark built from the store name. */
export function Logo({ className, onDark = false }: { className?: string; onDark?: boolean }) {
  const { data: s } = useSettings();
  const name = s?.['store.name'] || 'Sweet Computers and Communications';
  const logo = s?.['store.logoUrl'];
  return (
    <Link to="/" className={cn('flex shrink-0 items-center gap-2.5', className)} aria-label={`${name} home`}>
      {logo ? (
        <img src={logo} alt={name} className="h-9 w-auto max-w-[180px] object-contain" />
      ) : (
        <>
          <span className="grid size-9 place-items-center rounded-lg bg-gradient-to-br from-primary to-cyan text-lg font-extrabold text-white shadow-sm">
            S
          </span>
          <span className="flex flex-col leading-none">
            <span className={cn('text-base font-extrabold tracking-tight', onDark ? 'text-white' : 'text-navy dark:text-white')}>
              Sweet Computers
            </span>
            <span className={cn('text-[11px] font-medium tracking-wide', onDark ? 'text-white/70' : 'text-muted-foreground')}>
              and Communications
            </span>
          </span>
        </>
      )}
    </Link>
  );
}
