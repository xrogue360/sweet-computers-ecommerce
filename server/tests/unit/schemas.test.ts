import { describe, expect, it } from 'vitest';
import { loginSchema, phoneSchema, registerSchema } from '@shared/schemas/auth';
import { ROLES, ALL_PERMISSIONS } from '@shared/permissions';
import { childSlug, slugify } from '@shared/categories';
import { buildCategoryTree } from '../../src/routes/catalog';
import { escapeHtml, verificationEmail } from '../../src/services/email/templates';

describe('auth schemas', () => {
  it('normalises email and accepts a valid registration', () => {
    const r = registerSchema.parse({
      firstName: ' Ada ',
      lastName: 'Obi',
      email: '  Ada@Example.COM ',
      password: 'secret123',
      phone: '0803 123 4567',
    });
    expect(r.email).toBe('ada@example.com');
    expect(r.firstName).toBe('Ada');
    expect(r.phone).toBe('08031234567');
  });

  it('treats an empty phone as absent', () => {
    const r = registerSchema.parse({ firstName: 'A', lastName: 'B', email: 'a@b.co', password: 'secret123', phone: '' });
    expect(r.phone).toBeUndefined();
  });

  it('rejects weak passwords', () => {
    expect(registerSchema.safeParse({ firstName: 'A', lastName: 'B', email: 'a@b.co', password: 'short' }).success).toBe(false);
    expect(registerSchema.safeParse({ firstName: 'A', lastName: 'B', email: 'a@b.co', password: 'lettersonly' }).success).toBe(false);
  });

  it.each([
    ['+2348031234567', true],
    ['2349031234567', true],
    ['07011234567', true],
    ['0803123456', false],
    ['+14155552671', false],
  ])('phone %s valid=%s', (phone, ok) => {
    expect(phoneSchema.safeParse(phone).success).toBe(ok);
  });

  it('requires a password on login', () => {
    expect(loginSchema.safeParse({ email: 'a@b.co', password: '' }).success).toBe(false);
  });
});

describe('roles', () => {
  it('super admin has every permission; administrator lacks staff.manage', () => {
    expect([...ROLES.super_admin.permissions].sort()).toEqual([...ALL_PERMISSIONS].sort());
    expect(ROLES.administrator.permissions).not.toContain('staff.manage');
  });
  it('every role only references known permissions', () => {
    for (const role of Object.values(ROLES)) {
      for (const p of role.permissions) expect(ALL_PERMISSIONS).toContain(p);
    }
  });
});

describe('slugs and category tree', () => {
  it('slugifies names', () => {
    expect(slugify('Attendance & Time Management')).toBe('attendance-and-time-management');
    expect(childSlug('networking', 'Wi-Fi Adapters')).toBe('networking-wi-fi-adapters');
  });

  it('builds a tree and drops children of hidden parents', () => {
    const base = { description: null, imageUrl: null, sortOrder: 0 };
    const tree = buildCategoryTree([
      { ...base, id: '1', parentId: null, name: 'Computers', slug: 'computers' },
      { ...base, id: '2', parentId: '1', name: 'Laptops', slug: 'laptops' },
      { ...base, id: '3', parentId: 'hidden', name: 'Orphan', slug: 'orphan' },
    ]);
    expect(tree).toHaveLength(1);
    expect(tree[0]!.children.map((c) => c.slug)).toEqual(['laptops']);
    expect(tree[0]).not.toHaveProperty('parentId');
  });
});

describe('email templates', () => {
  it('escapes user-controlled values', () => {
    expect(escapeHtml('<script>"x"</script>')).toBe('&lt;script&gt;&quot;x&quot;&lt;/script&gt;');
    const brand = { storeName: 'Store', logoUrl: '', supportEmail: '', supportPhone: '', address: '', appUrl: 'https://x.test' };
    const mail = verificationEmail(brand, '<b>Eve</b>', 'https://x.test/verify?token=abc');
    expect(mail.html).not.toContain('<b>Eve</b>');
    expect(mail.html).toContain('&lt;b&gt;Eve&lt;/b&gt;');
  });
});
