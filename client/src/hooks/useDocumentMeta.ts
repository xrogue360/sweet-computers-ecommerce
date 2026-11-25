import { useEffect } from 'react';

/** Sets title/description/robots/canonical for SPA routes (full SSR meta arrives in Phase 7). */
export function useDocumentMeta(opts: { title?: string; description?: string; noindex?: boolean; storeName?: string }) {
  const { title, description, noindex, storeName = 'Sweet Computers and Communications' } = opts;
  useEffect(() => {
    document.title = title ? `${title} | ${storeName}` : storeName;
    setMeta('description', description);
    setMeta('robots', noindex ? 'noindex, nofollow' : undefined);
    let link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'canonical';
      document.head.appendChild(link);
    }
    link.href = window.location.origin + window.location.pathname;
  }, [title, description, noindex, storeName]);
}

function setMeta(name: string, content: string | undefined) {
  let el = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!content) {
    if (name === 'robots') el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement('meta');
    el.name = name;
    document.head.appendChild(el);
  }
  el.content = content;
}
