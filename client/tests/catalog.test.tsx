import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { toggleCsv, withParam } from '@/lib/catalog';
import { Price, Stars, StockBadge } from '@/components/product/ProductBits';

describe('URL filter helpers', () => {
  it('sets and removes params, resetting pagination', () => {
    const base = new URLSearchParams('q=router&page=3');
    expect(withParam(base, 'sort', 'price_asc').toString()).toBe('q=router&sort=price_asc');
    expect(withParam(base, 'q', '').toString()).toBe('');
    expect(withParam(base, 'page', '4').toString()).toBe('q=router&page=4');
  });
  it('toggles comma-separated values', () => {
    let p = new URLSearchParams();
    p = toggleCsv(p, 'brand', 'acme');
    p = toggleCsv(p, 'brand', 'zen');
    expect(p.get('brand')).toBe('acme,zen');
    p = toggleCsv(p, 'brand', 'acme');
    expect(p.get('brand')).toBe('zen');
    expect(toggleCsv(p, 'brand', 'zen').has('brand')).toBe(false);
  });
});

describe('product bits', () => {
  it('shows sale price with an accessible "was" price', () => {
    render(<Price price="740000.00" compareAt="780000.00" />);
    expect(screen.getByText(/740,000/)).toBeInTheDocument();
    expect(screen.getByText('Was', { exact: false })).toBeInTheDocument();
  });
  it('describes stock and ratings for screen readers', () => {
    render(
      <>
        <StockBadge stock={{ status: 'low_stock', available: 2 }} />
        <Stars value={4.5} count={12} />
      </>,
    );
    expect(screen.getByText('Only 2 left')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Rated 4.5 out of 5 from 12 reviews' })).toBeInTheDocument();
  });
});
