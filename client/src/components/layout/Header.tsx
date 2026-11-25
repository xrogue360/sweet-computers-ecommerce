import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router';
import { ChevronDown, ChevronRight, GitCompareArrows, LayoutDashboard, LogIn, LogOut, Menu, Moon, Sun, User, UserPlus } from 'lucide-react';
import { Heart, ShoppingCart } from 'lucide-react';
import { SearchBox } from '@/components/search/SearchBox';
import { useCart, useWishlistIds } from '@/hooks/useCart';
import { useCompare } from '@/hooks/useLocalList';
import { toast } from 'sonner';
import { Logo } from './Logo';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTrigger, SheetClose } from '@/components/ui/sheet';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/misc';
import { useCategories, useSettings } from '@/hooks/useStore';
import { useLogout, useMe } from '@/hooks/useAuth';
import { useTheme } from '@/hooks/useTheme';
import { cn } from '@/lib/utils';

export function AnnouncementBar() {
  const { data: s } = useSettings();
  const a = s?.['store.announcement'];
  if (!a?.enabled || !a.text) return null;
  const inner = <span className="truncate">{a.text}</span>;
  return (
    <div className="bg-navy px-4 py-2 text-center text-xs font-medium text-white sm:text-sm">
      {a.link ? (
        <a href={a.link} className="inline-flex max-w-full items-center gap-1 hover:underline">
          {inner}
          <ChevronRight className="size-3.5" aria-hidden />
        </a>
      ) : (
        inner
      )}
    </div>
  );
}

function AccountMenu() {
  const { data: user, isPending } = useMe();
  const logout = useLogout();
  const navigate = useNavigate();

  if (isPending) return <Skeleton className="hidden h-10 w-52 sm:block" />;
  if (!user) {
    return (
      <div className="hidden items-center gap-1 whitespace-nowrap sm:flex">
        <Button variant="ghost" asChild>
          <Link to="/login">Sign in</Link>
        </Button>
        <Button asChild>
          <Link to="/register">Create account</Link>
        </Button>
      </div>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="gap-2 px-2 sm:px-3" aria-label="Account menu">
          <span className="grid size-8 place-items-center rounded-full bg-secondary text-sm font-bold text-primary">
            {user.firstName.charAt(0).toUpperCase()}
          </span>
          <span className="hidden max-w-28 truncate md:inline">{user.firstName}</span>
          <ChevronDown className="hidden md:block" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuLabel>
          Signed in as
          <span className="block truncate font-medium text-foreground">{user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate('/account')}>
          <User /> My account
        </DropdownMenuItem>
        {user.permissions.length > 0 && (
          <DropdownMenuItem onSelect={() => navigate('/admin')}>
            <LayoutDashboard /> Admin dashboard
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => logout.mutate(undefined, { onError: (e) => toast.error(e.message) })}
        >
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ThemeToggle({ className }: { className?: string }) {
  const { theme, toggle } = useTheme();
  return (
    <Button variant="ghost" size="icon" onClick={toggle} className={className} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}>
      {theme === 'dark' ? <Sun /> : <Moon />}
    </Button>
  );
}

function MobileMenu() {
  const { data: categories } = useCategories();
  const { data: user } = useMe();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu">
          <Menu className="size-5" />
        </Button>
      </SheetTrigger>
      <SheetContent title="Menu">
        <nav aria-label="Mobile" className="p-2">
          <p className="px-3 pb-1 pt-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Shop by category</p>
          <ul>
            {categories?.map((c) => (
              <li key={c.id}>
                <div className="flex items-center">
                  <SheetClose asChild>
                    <Link to={`/category/${c.slug}`} className="flex-1 rounded-md px-3 py-3 font-medium hover:bg-muted">
                      {c.name}
                    </Link>
                  </SheetClose>
                  {c.children.length > 0 && (
                    <button
                      type="button"
                      className="grid size-11 place-items-center rounded-md hover:bg-muted"
                      aria-expanded={open === c.id}
                      aria-label={`Show ${c.name} subcategories`}
                      onClick={() => setOpen(open === c.id ? null : c.id)}
                    >
                      <ChevronDown className={cn('size-4 transition-transform', open === c.id && 'rotate-180')} />
                    </button>
                  )}
                </div>
                {open === c.id && (
                  <ul className="mb-2 ml-3 border-l pl-2">
                    {c.children.map((s) => (
                      <li key={s.id}>
                        <SheetClose asChild>
                          <Link to={`/category/${s.slug}`} className="block rounded-md px-3 py-2.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
                            {s.name}
                          </Link>
                        </SheetClose>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
          <div className="mt-3 border-t pt-3">
            {user ? (
              <SheetClose asChild>
                <Link to="/account" className="flex items-center gap-2 rounded-md px-3 py-3 font-medium hover:bg-muted">
                  <User className="size-4" /> My account
                </Link>
              </SheetClose>
            ) : (
              <>
                <SheetClose asChild>
                  <Link to="/login" className="flex items-center gap-2 rounded-md px-3 py-3 font-medium hover:bg-muted">
                    <LogIn className="size-4" /> Sign in
                  </Link>
                </SheetClose>
                <SheetClose asChild>
                  <Link to="/register" className="flex items-center gap-2 rounded-md px-3 py-3 font-medium hover:bg-muted">
                    <UserPlus className="size-4" /> Create account
                  </Link>
                </SheetClose>
              </>
            )}
          </div>
        </nav>
      </SheetContent>
    </Sheet>
  );
}

function CategoryNav() {
  const { data: categories, isPending } = useCategories();
  if (isPending) {
    return (
      // Same height as the loaded menu (44px) so nothing below shifts when it appears.
      <div className="flex h-11 items-center gap-6 px-2">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-4 w-20" />
        ))}
      </div>
    );
  }
  return (
    // Wraps onto a second row rather than overflowing on narrower desktop widths.
    <ul className="flex flex-wrap items-center gap-x-0.5">
      {categories?.map((c, i) => (
        <li key={c.id} className="group relative">
          <NavLink
            to={`/category/${c.slug}`}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-3 text-sm font-medium xl:px-3 text-foreground/80 transition-colors hover:text-primary',
                isActive && 'text-primary',
              )
            }
          >
            {c.name}
            {c.children.length > 0 && <ChevronDown className="size-3.5 opacity-60" aria-hidden />}
          </NavLink>
          {c.children.length > 0 && (
            <div className={cn('invisible absolute top-full z-40 w-60', categories.length - i <= 2 ? 'right-0' : 'left-0', ' translate-y-1 rounded-lg border bg-card p-2 opacity-0 shadow-xl transition-all group-focus-within:visible group-focus-within:translate-y-0 group-focus-within:opacity-100 group-hover:visible group-hover:translate-y-0 group-hover:opacity-100')}>
              <ul>
                {c.children.map((s) => (
                  <li key={s.id}>
                    <Link to={`/category/${s.slug}`} className="block rounded-md px-3 py-2 text-sm hover:bg-muted">
                      {s.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

function CompareLink() {
  const { ids } = useCompare();
  if (!ids.length) return null;
  return (
    <Button variant="ghost" size="icon" asChild className="relative">
      <Link to="/compare" aria-label={`Compare products (${ids.length})`}>
        <GitCompareArrows />
        <span className="absolute -right-0.5 -top-0.5 grid size-5 place-items-center rounded-full bg-primary text-[10px] font-bold text-white">{ids.length}</span>
      </Link>
    </Button>
  );
}

function CountBadge({ n }: { n: number }) {
  if (!n) return null;
  return (
    <span className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold text-white" aria-hidden>
      {n > 99 ? '99+' : n}
    </span>
  );
}

function WishlistLink() {
  const { data: me } = useMe();
  const { data: ids } = useWishlistIds();
  if (!me) return null;
  const n = ids?.length ?? 0;
  return (
    <Button variant="ghost" size="icon" asChild className="relative hidden sm:inline-flex">
      <Link to="/account/wishlist" aria-label={`Wishlist (${n} ${n === 1 ? 'item' : 'items'})`}>
        <Heart />
        <CountBadge n={n} />
      </Link>
    </Button>
  );
}

function CartLink() {
  const { data: cart } = useCart();
  const n = cart?.itemCount ?? 0;
  return (
    <Button variant="ghost" size="icon" asChild className="relative">
      <Link to="/cart" aria-label={`Cart (${n} ${n === 1 ? 'item' : 'items'})`}>
        <ShoppingCart />
        <CountBadge n={n} />
      </Link>
    </Button>
  );
}

export function Header() {
  return (
    <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-4 sm:gap-4">
        <MobileMenu />
        <Logo />
        <SearchBox className="mx-auto hidden w-full max-w-xl md:block" />
        <div className="ml-auto flex items-center gap-1 md:ml-0">
          <CompareLink />
          <ThemeToggle />
          <WishlistLink />
          <AccountMenu />
          <CartLink />
        </div>
      </div>
      <div className="px-4 pb-3 md:hidden">
        <SearchBox />
      </div>
      <nav aria-label="Categories" className="hidden border-t lg:block">
        <div className="mx-auto max-w-7xl px-2">
          <CategoryNav />
        </div>
      </nav>
    </header>
  );
}
