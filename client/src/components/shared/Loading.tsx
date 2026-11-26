import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useIsFetching } from '@tanstack/react-query';

// ───────────── First-load preloader (markup + CSS live in index.html) ─────────────

let preloaderGone = false;
/** Fades out and removes the index.html preloader. Safe to call more than once. */
export function hidePreloader() {
  if (preloaderGone) return;
  preloaderGone = true;
  const el = document.getElementById('sc-preloader');
  if (!el) return;
  el.classList.add('sc-done');
  setTimeout(() => el.remove(), 400);
}

/** Rendered next to the app inside the root Suspense: its effect runs once the first screen is on show. */
export function PreloaderDone() {
  useEffect(hidePreloader, []);
  return null;
}

// ───────────── Route chunk loading (lazy pages) ─────────────

let pending = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Put inside a <Suspense> fallback: tells the top bar a page is downloading. */
export function RouteLoading() {
  useEffect(() => {
    pending++;
    emit();
    return () => {
      pending--;
      emit();
    };
  }, []);
  return null;
}

// ───────────── Top loading bar ─────────────

type Phase = 'idle' | 'loading' | 'finishing';

/**
 * Thin bar at the top of the window while a page or its first data is loading. Background
 * refreshes of data already on screen don't trigger it. Appears only after 150 ms, so fast
 * navigations don't flicker.
 */
export function TopLoadingBar() {
  const routes = useSyncExternalStore(subscribe, () => pending);
  // Only queries with nothing to show yet (first load of a page's data), not background refetches.
  const fetching = useIsFetching({ predicate: (q) => q.state.data === undefined && q.state.fetchStatus === 'fetching' });
  const busy = routes > 0 || fetching > 0;
  const [phase, setPhase] = useState<Phase>('idle');
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  useEffect(() => {
    if (busy) {
      if (phaseRef.current === 'loading') return;
      const t = setTimeout(() => setPhase('loading'), 150);
      return () => clearTimeout(t);
    }
    if (phaseRef.current !== 'loading') return;
    setPhase('finishing');
    const t = setTimeout(() => setPhase('idle'), 450);
    return () => clearTimeout(t);
  }, [busy]);

  if (phase === 'idle') return null;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-[3px]">
      <div
        key={phase === 'loading' ? 'loading' : 'finishing'}
        className={`h-full origin-left bg-gradient-to-r from-primary via-sky-400 to-primary shadow-[0_0_8px_rgba(56,189,248,0.7)] ${phase === 'loading' ? 'sc-bar-grow' : 'sc-bar-finish'}`}
      />
    </div>
  );
}
