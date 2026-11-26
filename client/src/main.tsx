import { StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster, toast } from 'sonner';
import { takeFlashMessage } from '@/hooks/useAuth';
import App from './App';
import { ErrorBoundary } from '@/components/shared/ErrorBoundary';
import { PreloaderDone, TopLoadingBar } from '@/components/shared/Loading';
import { ApiError } from '@/lib/api';
import '@fontsource-variable/inter/wght.css'; // self-hosted Inter (no third-party font request)
import './styles/index.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      // Don't retry client errors (401/403/404); retry transient failures once.
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 1,
    },
  },
});

const flash = takeFlashMessage();
if (flash) setTimeout(() => toast.success(flash), 0);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <TopLoadingBar />
        <Suspense fallback={null}>
          <App />
          <PreloaderDone />
        </Suspense>
        <Toaster position="top-center" richColors closeButton />
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
);
