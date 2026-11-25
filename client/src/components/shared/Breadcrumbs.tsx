import { Link } from 'react-router';
import { ChevronRight } from 'lucide-react';

export function Breadcrumbs({ items }: { items: { name: string; href?: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
      <ol className="flex flex-wrap items-center gap-1">
        <li>
          <Link to="/" className="hover:text-primary">Home</Link>
        </li>
        {items.map((it, i) => (
          <li key={i} className="flex items-center gap-1">
            <ChevronRight className="size-3.5" aria-hidden />
            {it.href && i < items.length - 1 ? (
              <Link to={it.href} className="hover:text-primary">{it.name}</Link>
            ) : (
              <span aria-current="page" className="line-clamp-1 font-medium text-foreground">{it.name}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
