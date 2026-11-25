import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { formatNaira, whatsappLink } from '@/lib/utils';
import { safeNext } from '@/components/shared/Guards';
import { applyServerErrors } from '@/lib/forms';
import { ApiError } from '@/lib/api';
import { Field, Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

describe('formatting helpers', () => {
  it('formats naira amounts from numbers and Decimal strings', () => {
    expect(formatNaira(1250000)).toMatch(/₦\s?1,250,000/);
    expect(formatNaira('499999.50')).toMatch(/₦\s?500,000/);
    expect(formatNaira('not-a-number')).toBe('');
  });

  it('builds WhatsApp links only from configured numbers', () => {
    expect(whatsappLink('+234 803 123 4567')).toBe('https://wa.me/2348031234567');
    expect(whatsappLink('')).toBeNull();
  });
});

describe('safeNext', () => {
  it('blocks open redirects', () => {
    expect(safeNext('/account/profile')).toBe('/account/profile');
    expect(safeNext('//evil.test')).toBe('/account');
    expect(safeNext('https://evil.test')).toBe('/account');
    expect(safeNext(null, '/')).toBe('/');
  });
});

describe('applyServerErrors', () => {
  it('maps API field errors onto the form and returns the message', () => {
    const setError = vi.fn();
    const msg = applyServerErrors(new ApiError(400, 'BAD_REQUEST', 'Check fields', { email: ['Taken'], _: ['x'] }), setError);
    expect(msg).toBe('Check fields');
    expect(setError).toHaveBeenCalledWith('email', { type: 'server', message: 'Taken' });
    expect(setError).toHaveBeenCalledTimes(1);
  });
});

describe('accessible form field', () => {
  it('wires label, aria-invalid and error description', () => {
    render(
      <Field id="email" label="Email" error="Required">
        {(a) => <Input {...a} />}
      </Field>,
    );
    const input = screen.getByLabelText('Email');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', 'email-error');
    expect(screen.getByRole('alert')).toHaveTextContent('Required');
  });

  it('disables buttons while loading', () => {
    render(<Button loading>Save</Button>);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
});
