import { Suspense, useEffect } from 'react';
import { Link, NavLink, Outlet, ScrollRestoration, useLocation } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, BarChart3, Bell, Boxes, FileText, HelpCircle, History, KeyRound, LayoutDashboard, LifeBuoy, Mail, Megaphone, Package, Settings as SettingsIcon, ShieldCheck, ShoppingBag, Star, Tag, Tags, Truck, UserCog, Users } from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useNavigate } from 'react-router';
import { Logo } from '@/components/layout/Logo';
import { Badge, Card, Skeleton } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { hasPermission, useMe } from '@/hooks/useAuth';
import { useDocumentMeta } from '@/hooks/useDocumentMeta';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { RouteLoading } from '@/components/shared/Loading';

/** Navigation is filtered by permission; the API enforces the same permissions on every request. */
const NAV = [
  { group: 'Overview', to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true, perm: null },
  { group: 'Overview', to: '/admin/orders', label: 'Orders', icon: ShoppingBag, perm: 'orders.read' },
  { group: 'Overview', to: '/admin/reports', label: 'Reports', icon: BarChart3, perm: 'dashboard.view' },
  { group: 'Catalogue', to: '/admin/products', label: 'Products', icon: Package, perm: 'products.read' },
  { group: 'Catalogue', to: '/admin/categories', label: 'Categories', icon: Tags, perm: 'categories.write' },
  { group: 'Catalogue', to: '/admin/brands', label: 'Brands', icon: Tag, perm: 'categories.write' },
  { group: 'Catalogue', to: '/admin/inventory', label: 'Inventory', icon: Boxes, perm: 'inventory.read' },
  { group: 'Catalogue', to: '/admin/digital', label: 'Digital delivery', icon: KeyRound, perm: 'orders.write' },
  { group: 'Customers', to: '/admin/customers', label: 'Customers', icon: Users, perm: 'customers.read' },
  { group: 'Customers', to: '/admin/reviews', label: 'Reviews', icon: Star, perm: 'reviews.moderate' },
  { group: 'Customers', to: '/admin/support', label: 'Support', icon: LifeBuoy, perm: 'support.manage' },
  { group: 'Customers', to: '/admin/faq', label: 'FAQ', icon: HelpCircle, perm: 'support.manage' },
  { group: 'Marketing', to: '/admin/marketing', label: 'Promotions & banners', icon: Megaphone, perm: 'promotions.write' },
  { group: 'Marketing', to: '/admin/newsletter', label: 'Newsletter', icon: Mail, perm: 'newsletter.manage' },
  { group: 'Store setup', to: '/admin/settings', label: 'Settings', icon: SettingsIcon, perm: 'settings.write' },
  { group: 'Store setup', to: '/admin/delivery', label: 'Delivery', icon: Truck, perm: 'settings.write' },
  { group: 'Store setup', to: '/admin/pages', label: 'Pages & policies', icon: FileText, perm: 'settings.write' },
  { group: 'Team', to: '/admin/staff', label: 'Staff', icon: UserCog, perm: 'staff.manage' },
  { group: 'Team', to: '/admin/roles', label: 'Roles & permissions', icon: ShieldCheck, perm: 'staff.manage' },
  { group: 'Team', to: '/admin/audit-log', label: 'Audit log', icon: History, perm: 'audit.read' },
] as const;

interface StaffNotification { id: string; title: string; body: string | null; link: string | null; readAt: string | null; createdAt: string }

function Notifications() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ['admin', 'notifications'], queryFn: () => api<{ notifications: StaffNotification[]; unread: number }>('/admin/notifications'), refetchInterval: 60_000 });
  const read = useMutation({ mutationFn: () => api('/admin/notifications/read', { method: 'POST' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'notifications'] }) });
  const unread = q.data?.unread ?? 0;
  return (
    <DropdownMenu onOpenChange={(o) => { if (!o && unread) read.mutate(); }}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={`Notifications (${unread} unread)`}>
          <Bell />
          {unread > 0 && <span className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-destructive px-1 text-[10px] font-bold text-white" aria-hidden>{unread}</span>}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-80">
        <DropdownMenuLabel>Notifications</DropdownMenuLabel>
        {q.data?.notifications.length ? q.data.notifications.map((n) => (
          <DropdownMenuItem key={n.id} onSelect={() => n.link && navigate(n.link)} className={cn('flex-col items-start gap-0', !n.readAt && 'bg-secondary/60')}>
            <span className="font-medium">{n.title}</span>
            {n.body && <span className="text-xs text-muted-foreground">{n.body}</span>}
          </DropdownMenuItem>
        )) : <p className="px-3 py-4 text-sm text-muted-foreground">No notifications yet.</p>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AdminLayout() {
  useDocumentMeta({ title: 'Admin', noindex: true });
  const { data: user } = useMe();
  const visible = NAV.filter((n) => !n.perm || hasPermission(user, n.perm));
  const { pathname } = useLocation();
  // Keep the current page's menu item in view (the menu scrolls on its own on desktop, sideways on phones).
  useEffect(() => {
    document.querySelector('nav[aria-label="Admin"] a[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [pathname, visible.length]);
  return (
    <div className="flex min-h-dvh flex-col bg-muted/40 md:flex-row">
      <aside className="border-b bg-navy text-white print:hidden md:sticky md:top-0 md:flex md:h-dvh md:w-64 md:shrink-0 md:flex-col md:border-b-0">
        <div className="flex shrink-0 items-center justify-between p-4">
          <Logo onDark />
        </div>
        {/* The menu scrolls by itself on desktop, so every item is reachable on short laptop screens. */}
        <nav aria-label="Admin" className="admin-nav-scroll px-2 pb-3 md:min-h-0 md:flex-1 md:overflow-y-auto md:overscroll-contain">
          <ul className="flex gap-1 overflow-x-auto md:flex-col md:gap-0.5 md:overflow-visible">
            {visible.map(({ to, label, icon: Icon, group, ...n }, i) => (
              <li key={to} className="shrink-0">
                {group !== visible[i - 1]?.group && (
                  <p className={cn('hidden px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-white/45 md:block', i > 0 && 'mt-4')}>{group}</p>
                )}
                <NavLink
                  to={to}
                  end={'end' in n}
                  className={({ isActive }) =>
                    cn('flex items-center gap-2 rounded-md px-3 py-2.5 text-sm font-medium text-white/75 hover:bg-white/10 hover:text-white md:py-2', isActive && 'bg-white/15 text-white')
                  }
                >
                  <Icon className="size-4" aria-hidden /> {label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="flex items-center justify-between gap-3 border-b bg-background px-4 py-3 sm:px-6">
          <Button variant="ghost" size="sm" asChild>
            <Link to="/"><ArrowLeft /> View store</Link>
          </Button>
          <div className="flex items-center gap-3">
          <Notifications />
          <div className="text-right text-sm">
            <p className="font-semibold">{user?.firstName} {user?.lastName}</p>
            <p className="text-xs text-muted-foreground">{user?.role?.name}</p>
          </div>
          </div>
        </header>
        <main id="main" className="p-4 sm:p-6">
          <Suspense fallback={<><RouteLoading /><Skeleton className="h-64 w-full" /></>}>
            <Outlet />
          </Suspense>
        </main>
      </div>
      <ScrollRestoration />
    </div>
  );
}

export function AdminOverview() {
  const { data: user } = useMe();
  if (!user) return null;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Welcome, {user.firstName}</h1>
        <p className="text-muted-foreground">You are signed in as <strong>{user.role?.name}</strong>.</p>
      </div>
      <Card className="p-5">
        <h2 className="font-semibold">Your permissions</h2>
        <p className="mb-3 text-sm text-muted-foreground">Every action is re-checked on the server; this list only reflects what the API allows you to do.</p>
        <ul className="flex flex-wrap gap-2">
          {user.permissions.map((p) => (
            <li key={p}><Badge variant="muted" className="font-mono">{p}</Badge></li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

interface RolesResponse {
  roles: { key: string; name: string; description: string | null; staffCount: number; permissions: string[] }[];
  permissionCatalog: Record<string, string>;
}

export function AdminRoles() {
  const q = useQuery({ queryKey: ['admin', 'roles'], queryFn: () => api<RolesResponse>('/admin/roles') });
  if (q.isPending) return <Skeleton className="h-96 w-full" />;
  if (q.isError) return <p className="text-destructive">{q.error.message}</p>;
  const { roles, permissionCatalog } = q.data;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Roles & permissions</h1>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <caption className="sr-only">Permissions granted to each staff role</caption>
          <thead>
            <tr className="border-b bg-muted/50 text-left">
              <th scope="col" className="p-3 font-semibold">Permission</th>
              {roles.map((r) => (
                <th key={r.key} scope="col" className="p-3 text-center font-semibold">
                  {r.name}
                  <span className="block text-xs font-normal text-muted-foreground">{r.staffCount} staff</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Object.entries(permissionCatalog).map(([key, desc]) => (
              <tr key={key} className="border-b last:border-0">
                <th scope="row" className="p-3 text-left font-normal">
                  <span className="font-mono text-xs">{key}</span>
                  <span className="block text-xs text-muted-foreground">{desc}</span>
                </th>
                {roles.map((r) => (
                  <td key={r.key} className="p-3 text-center">
                    {r.permissions.includes(key) ? <span aria-label="Granted" className="text-success">●</span> : <span aria-label="Not granted" className="text-muted-foreground/40">○</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

interface AuditResponse {
  logs: { id: string; action: string; entityType: string | null; entityId: string | null; ipAddress: string | null; createdAt: string; actor: { email: string; firstName: string; lastName: string } | null }[];
}

export function AdminAuditLog() {
  const q = useQuery({ queryKey: ['admin', 'audit'], queryFn: () => api<AuditResponse>('/admin/audit-logs?limit=100') });
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Audit log</h1>
      {q.isPending ? (
        <Skeleton className="h-96 w-full" />
      ) : q.isError ? (
        <p className="text-destructive">{q.error.message}</p>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b bg-muted/50 text-left">
                <th className="p-3">When</th>
                <th className="p-3">Action</th>
                <th className="p-3">Actor</th>
                <th className="p-3">IP</th>
              </tr>
            </thead>
            <tbody>
              {q.data.logs.map((l) => (
                <tr key={l.id} className="border-b last:border-0">
                  <td className="whitespace-nowrap p-3">{new Date(l.createdAt).toLocaleString('en-NG')}</td>
                  <td className="p-3 font-mono text-xs">{l.action}</td>
                  <td className="p-3">{l.actor ? l.actor.email : '—'}</td>
                  <td className="p-3 text-muted-foreground">{l.ipAddress ?? '—'}</td>
                </tr>
              ))}
              {q.data.logs.length === 0 && (
                <tr><td colSpan={4} className="p-6 text-center text-muted-foreground">No audit events yet.</td></tr>
              )}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
