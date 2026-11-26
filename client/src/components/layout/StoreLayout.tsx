import { Suspense } from 'react';
import { Outlet, ScrollRestoration } from 'react-router';
import { AnnouncementBar, Header } from './Header';
import { Footer } from './Footer';
import { Skeleton } from '@/components/ui/misc';
import { useSettings } from '@/hooks/useStore';
import { useMe } from '@/hooks/useAuth';
import { RouteLoading } from '@/components/shared/Loading';

function MaintenanceNotice({ message }: { message: string }) {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center gap-3 px-6 text-center">
      <h1 className="text-3xl font-bold text-navy dark:text-white">We'll be right back</h1>
      <p className="text-muted-foreground">{message || 'The store is undergoing scheduled maintenance. Please check back shortly.'}</p>
    </main>
  );
}

export function StoreLayout() {
  const { data: s } = useSettings();
  const { data: user } = useMe();
  const maintenance = s?.['store.maintenance'];
  // Staff can still browse the storefront during maintenance.
  const blocked = maintenance?.enabled && !(user && user.permissions.length > 0);

  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-white">
        Skip to content
      </a>
      <AnnouncementBar />
      <Header />
      {blocked ? (
        <MaintenanceNotice message={maintenance?.message ?? ''} />
      ) : (
        <main id="main" className="flex-1">
          <Suspense fallback={<div className="mx-auto min-h-[100dvh] max-w-7xl space-y-4 px-4 py-10"><RouteLoading /><Skeleton className="h-10 w-1/3" /><Skeleton className="h-64 w-full" /></div>}>
            <Outlet />
          </Suspense>
        </main>
      )}
      <Footer />
      <ScrollRestoration />
    </div>
  );
}
