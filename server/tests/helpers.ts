import request from 'supertest';
import type { Express } from 'express';
import { CSRF_COOKIE, CSRF_HEADER } from '@shared/api';

/**
 * A cookie-keeping test client that behaves like the browser SPA:
 * fetches a CSRF cookie first and echoes it on unsafe requests.
 */
export async function browserClient(app: Express) {
  const agent = request.agent(app);
  const res = await agent.get('/api/auth/me');
  const setCookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const csrf = setCookie.map((c) => c.match(new RegExp(`^${CSRF_COOKIE}=([^;]+)`))?.[1]).find(Boolean);
  if (!csrf) throw new Error('No CSRF cookie issued');
  return {
    agent,
    csrf,
    get: (url: string) => agent.get(url),
    post: (url: string, body?: object) => agent.post(url).set(CSRF_HEADER, csrf).send(body ?? {}),
    patch: (url: string, body?: object) => agent.patch(url).set(CSRF_HEADER, csrf).send(body ?? {}),
  };
}

export const uniqueEmail = (p = 'user') => `${p}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}@example.test`;

/**
 * Registers a customer and follows the emailed verification link, which signs them in on `c`.
 * (Registration alone no longer signs anyone in.)
 */
export async function registerVerified(
  c: Awaited<ReturnType<typeof browserClient>>,
  data: { firstName: string; lastName: string; email: string; password: string },
) {
  const res = await c.post('/api/auth/register', data);
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  const { sentTestEmails } = await import('../src/services/email/mailer');
  const mail = [...sentTestEmails].reverse().find((m) => m.to === data.email.toLowerCase() && m.template === 'verification');
  if (!mail) throw new Error(`no verification email for ${data.email}`);
  const token = new URL(mail.email.text.match(/https?:\/\/\S+/)![0]).searchParams.get('token')!;
  const verified = await c.post('/api/auth/verify-email', { token });
  if (verified.status !== 200) throw new Error(`verify failed: ${verified.status}`);
  return verified;
}
