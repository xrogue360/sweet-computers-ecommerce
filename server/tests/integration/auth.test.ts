import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../../src/app';
import { prisma } from '../../src/lib/prisma';
import { sentTestEmails } from '../../src/services/email/mailer';
import { hashPassword } from '../../src/auth/password';
import { browserClient, registerVerified, uniqueEmail } from '../helpers';

let app: Express;
const PASSWORD = 'Sw33tPassw0rd';

function tokenFromLastEmail(to: string, template: string) {
  const mail = [...sentTestEmails].reverse().find((m) => m.to === to && m.template === template);
  if (!mail) throw new Error(`no ${template} email to ${to}`);
  return new URL(mail.email.text.match(/https?:\/\/\S+/)![0]).searchParams.get('token')!;
}

/** Registers AND verifies (the verification link signs the customer in on `c`). */
async function register(email = uniqueEmail()) {
  const c = await browserClient(app);
  const res = await registerVerified(c, { firstName: 'Ada', lastName: 'Obi', email, password: PASSWORD });
  return { c, res, email };
}

beforeAll(() => {
  app = createApp();
});
beforeEach(async () => {
  await prisma.rateLimitBucket.deleteMany();
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('health & public endpoints (MySQL)', () => {
  it('reports DB ok and honest integration status', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.db).toBe('ok');
    expect(res.body.integrations.smtp).toBe('unconfigured');
  });

  it('returns seeded category tree and empty business contacts', async () => {
    const cats = await request(app).get('/api/categories');
    expect(cats.status).toBe(200);
    const slugs = cats.body.categories.map((c: { slug: string }) => c.slug);
    expect(slugs).toEqual(expect.arrayContaining(['computers', 'networking', 'software']));
    const computers = cats.body.categories.find((c: { slug: string }) => c.slug === 'computers');
    expect(computers.children.map((c: { name: string }) => c.name)).toContain('Laptops');

    const s = await request(app).get('/api/settings/public');
    expect(s.body.settings['contact.phone']).toBe('');
    expect(s.body.settings['bank.transfer'].enabled).toBe(false);
  });

  it('serves robots.txt excluding private areas', async () => {
    const res = await request(app).get('/robots.txt');
    expect(res.text).toContain('Disallow: /admin');
    expect(res.text).toContain('Disallow: /checkout');
  });
});

describe('CSRF', () => {
  it('rejects unsafe requests without the CSRF header', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'a@b.co', password: 'x' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_INVALID');
  });

  it('rejects a foreign Origin', async () => {
    const c = await browserClient(app);
    const res = await c.post('/api/auth/login', { email: 'a@b.co', password: 'x' }).set('Origin', 'https://evil.test');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_ORIGIN');
  });
});

describe('registration & login', () => {
  it('requires email verification before the account can sign in; the link signs the customer in', async () => {
    const email = uniqueEmail();
    const c = await browserClient(app);
    const res = await c.post('/api/auth/register', { firstName: 'Ada', lastName: 'Obi', email, password: PASSWORD });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ verificationRequired: true, email });
    expect(String(res.headers['set-cookie'] ?? '')).not.toMatch(/sc_session=/);
    expect((await c.get('/api/auth/me')).body.user).toBeNull();

    // Correct password but unverified: refused, and a fresh link is sent.
    const before = sentTestEmails.filter((m) => m.to === email && m.template === 'verification').length;
    const login = await c.post('/api/auth/login', { email, password: PASSWORD });
    expect(login.status).toBe(403);
    expect(login.body.error.code).toBe('EMAIL_NOT_VERIFIED');
    expect(sentTestEmails.filter((m) => m.to === email && m.template === 'verification').length).toBe(before + 1);

    // Registering again with the same unverified email just resends the link.
    expect((await c.post('/api/auth/register', { firstName: 'Ada', lastName: 'Obi', email, password: PASSWORD })).status).toBe(201);

    const verified = await c.post('/api/auth/verify-email', { token: tokenFromLastEmail(email, 'verification') });
    expect(verified.status).toBe(200);
    expect(verified.body.user).toMatchObject({ email, emailVerified: true, role: null, permissions: [] });
    expect(verified.headers['set-cookie']!.toString()).toMatch(/sc_session=.*HttpOnly/i);
    const me = await c.get('/api/auth/me');
    expect(me.body.user.email).toBe(email);

    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user.passwordHash).not.toContain(PASSWORD);
    expect(user.passwordHash.startsWith('$2')).toBe(true);
    expect(sentTestEmails.some((m) => m.to === email && m.template === 'verification')).toBe(true);
  });

  it('rejects duplicate emails (case-insensitive) and invalid input with field errors', async () => {
    const { email } = await register();
    const c = await browserClient(app);
    const dup = await c.post('/api/auth/register', { firstName: 'A', lastName: 'B', email: email.toUpperCase(), password: PASSWORD });
    expect(dup.status).toBe(409);

    const bad = await c.post('/api/auth/register', { firstName: '', lastName: 'B', email: 'nope', password: 'x' });
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.body.error.fields)).toEqual(expect.arrayContaining(['firstName', 'email', 'password']));
  });

  it('logs in, logs out and invalidates the server-side session', async () => {
    const { email } = await register();
    const c = await browserClient(app);
    const wrong = await c.post('/api/auth/login', { email, password: 'WrongPass1' });
    expect(wrong.status).toBe(401);

    const ok = await c.post('/api/auth/login', { email, password: PASSWORD });
    expect(ok.status).toBe(200);
    expect((await c.get('/api/auth/me')).body.user.email).toBe(email);

    await c.post('/api/auth/logout');
    expect((await c.get('/api/auth/me')).body.user).toBeNull();
  });

  it('blocks disabled accounts', async () => {
    const { email } = await register();
    await prisma.user.update({ where: { email }, data: { isActive: false } });
    const c = await browserClient(app);
    const res = await c.post('/api/auth/login', { email, password: PASSWORD });
    expect(res.status).toBe(403);
  });

  it('rate-limits repeated login attempts per email (durable MySQL buckets)', async () => {
    const email = uniqueEmail('ratelimit');
    const c = await browserClient(app);
    const statuses: number[] = [];
    for (let i = 0; i < 10; i++) statuses.push((await c.post('/api/auth/login', { email, password: 'WrongPass1' })).status);
    expect(statuses.slice(0, 8).every((s) => s === 401)).toBe(true);
    expect(statuses.slice(8)).toEqual([429, 429]);
    expect(await prisma.rateLimitBucket.count({ where: { key: { startsWith: 'login-email:' } } })).toBeGreaterThan(0);
  });
});

describe('email verification', () => {
  it('verifies once with a single-use token', async () => {
    const email = uniqueEmail();
    const c = await browserClient(app);
    await c.post('/api/auth/register', { firstName: 'Ada', lastName: 'Obi', email, password: PASSWORD });
    const token = tokenFromLastEmail(email, 'verification');

    const ok = await c.post('/api/auth/verify-email', { token });
    expect(ok.status).toBe(200);
    expect((await c.get('/api/auth/me')).body.user.emailVerified).toBe(true);

    const reuse = await c.post('/api/auth/verify-email', { token });
    expect(reuse.status).toBe(400);
  });

  it('resends links by email without revealing whether the account exists', async () => {
    const c = await browserClient(app);
    const a = await c.post('/api/auth/resend-verification', { email: uniqueEmail('ghost') });
    const email = uniqueEmail();
    await c.post('/api/auth/register', { firstName: 'Ada', lastName: 'Obi', email, password: PASSWORD });
    const b = await c.post('/api/auth/resend-verification', { email });
    expect(a.body).toEqual(b.body);
  });
});

describe('password reset', () => {
  it('does not reveal whether an email exists', async () => {
    const c = await browserClient(app);
    const res = await c.post('/api/auth/forgot-password', { email: uniqueEmail('ghost') });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  it('resets the password, signs out all sessions, and the token is single-use', async () => {
    const { c: oldDevice, email } = await register();
    const c = await browserClient(app);
    await c.post('/api/auth/forgot-password', { email });
    const token = tokenFromLastEmail(email, 'password_reset');

    const NEW = 'BrandNewPass9';
    expect((await c.post('/api/auth/reset-password', { token, password: NEW })).status).toBe(200);
    expect((await c.post('/api/auth/reset-password', { token, password: NEW })).status).toBe(400);
    expect((await oldDevice.get('/api/auth/me')).body.user).toBeNull();

    expect((await c.post('/api/auth/login', { email, password: PASSWORD })).status).toBe(401);
    expect((await c.post('/api/auth/login', { email, password: NEW })).status).toBe(200);
  });

  it('rejects expired reset tokens', async () => {
    const { email } = await register();
    const c = await browserClient(app);
    await c.post('/api/auth/forgot-password', { email });
    const token = tokenFromLastEmail(email, 'password_reset');
    await prisma.authToken.updateMany({ where: { user: { email }, type: 'PASSWORD_RESET' }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await c.post('/api/auth/reset-password', { token, password: 'Another1Pass' })).status).toBe(400);
  });
});

describe('account', () => {
  it('requires auth, updates profile, and change-password keeps only the current session', async () => {
    const anon = await browserClient(app);
    expect((await anon.patch('/api/account/profile', { firstName: 'X', lastName: 'Y' })).status).toBe(401);

    const { c, email } = await register();
    const other = await browserClient(app);
    await other.post('/api/auth/login', { email, password: PASSWORD });

    const p = await c.patch('/api/account/profile', { firstName: 'Adaeze', lastName: 'Obi', phone: '+2348031234567' });
    expect(p.status).toBe(200);
    expect(p.body.user.firstName).toBe('Adaeze');

    const wrong = await c.post('/api/account/change-password', { currentPassword: 'nope', newPassword: 'NewPassw0rd' });
    expect(wrong.status).toBe(400);
    const ok = await c.post('/api/account/change-password', { currentPassword: PASSWORD, newPassword: 'NewPassw0rd' });
    expect(ok.status).toBe(200);

    expect((await c.get('/api/auth/me')).body.user).not.toBeNull();
    expect((await other.get('/api/auth/me')).body.user).toBeNull();
  });
});

describe('role-based permissions', () => {
  async function staffClient(roleKey: string) {
    const role = await prisma.role.findUniqueOrThrow({ where: { key: roleKey } });
    const email = uniqueEmail(roleKey);
    await prisma.user.create({
      data: { email, passwordHash: await hashPassword(PASSWORD), firstName: 'Staff', lastName: roleKey, roleId: role.id, emailVerifiedAt: new Date() },
    });
    const c = await browserClient(app);
    const login = await c.post('/api/auth/login', { email, password: PASSWORD });
    expect(login.status).toBe(200);
    return c;
  }

  it('customers cannot reach /api/admin', async () => {
    const { c } = await register();
    expect((await c.get('/api/admin/session')).status).toBe(403);
    expect((await request(app).get('/api/admin/session')).status).toBe(401);
  });

  it('super admin can manage roles; customer support cannot; staff logins are audited', async () => {
    const sa = await staffClient('super_admin');
    const roles = await sa.get('/api/admin/roles');
    expect(roles.status).toBe(200);
    expect(roles.body.roles.map((r: { key: string }) => r.key)).toEqual(
      expect.arrayContaining(['super_admin', 'administrator', 'sales_manager', 'inventory_manager', 'customer_support']),
    );
    expect((await sa.get('/api/admin/audit-logs')).body.logs.some((l: { action: string }) => l.action === 'auth.login.staff')).toBe(true);

    const support = await staffClient('customer_support');
    expect((await support.get('/api/admin/session')).status).toBe(200);
    expect((await support.get('/api/admin/roles')).status).toBe(403);
    expect((await support.get('/api/admin/audit-logs')).status).toBe(403);
  });

  it('administrator cannot manage staff', async () => {
    const admin = await staffClient('administrator');
    expect((await admin.get('/api/admin/roles')).status).toBe(403);
    expect((await admin.get('/api/admin/audit-logs')).status).toBe(200);
  });
});

describe('api fallbacks', () => {
  it('maps framework 4xx errors to 4xx, not 500', async () => {
    const { errorHandler } = await import('../../src/middleware/errorHandler');
    const express = (await import('express')).default;
    const mini = express();
    mini.get('/x', (_req, _res, next) => next(Object.assign(new Error('ENOENT'), { status: 404 })));
    mini.use(errorHandler);
    expect((await request(mini).get('/x')).status).toBe(404);
  });

  it('returns JSON 404 for unknown API routes and 400 for malformed JSON', async () => {
    expect((await request(app).get('/api/nope')).status).toBe(404);
    const c = await browserClient(app);
    const res = await c.agent.post('/api/auth/login').set('x-csrf-token', c.csrf).set('content-type', 'application/json').send('{bad');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_JSON');
  });
});
