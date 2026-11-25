import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { useDocumentMeta } from '@/hooks/useDocumentMeta';

export default function NotFound() {
  useDocumentMeta({ title: 'Page not found', noindex: true });
  return (
    <div className="mx-auto flex min-h-[55vh] max-w-xl flex-col items-center justify-center px-6 py-16 text-center">
      <p className="bg-gradient-to-r from-primary to-cyan bg-clip-text text-7xl font-extrabold text-transparent">404</p>
      <h1 className="mt-4 text-2xl font-bold">We couldn't find that page</h1>
      <p className="mt-2 text-muted-foreground">The link may be broken, or the page may have moved.</p>
      <div className="mt-6 flex gap-3">
        <Button asChild>
          <Link to="/">Back to home</Link>
        </Button>
        <Button variant="outline" asChild>
          <Link to="/#categories">Browse categories</Link>
        </Button>
      </div>
    </div>
  );
}
