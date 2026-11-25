import { absoluteUrl } from '../media';
import nodemailer, { type Transporter } from 'nodemailer';
import { env, isProd, isTest } from '../../config/env';
import { logger } from '../../lib/logger';
import { prisma } from '../../lib/prisma';
import { getPublicSettings } from '../settings';
import type { Brand, RenderedEmail } from './templates';

/**
 * Email delivery. Two interchangeable providers:
 *  - Resend (recommended): HTTPS API — works on shared hosting even where outbound SMTP ports
 *    are blocked, and has better deliverability. Set RESEND_API_KEY and a MAIL_FROM on a domain
 *    you have verified in Resend.
 *  - SMTP: e.g. a cPanel mailbox. Set SMTP_HOST/PORT/SECURE/USER/PASS.
 * Resend wins if both are set. With neither, nothing is sent (see sendEmail).
 */
export type EmailProvider = 'resend' | 'smtp';

export function emailProvider(): EmailProvider | null {
  if (env.RESEND_API_KEY) return 'resend';
  if (env.SMTP_HOST) return 'smtp';
  return null;
}

export function emailConfigured(): boolean {
  return emailProvider() !== null;
}

let transporter: Transporter | null = null;
function smtpTransporter(): Transporter {
  transporter ??= nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    // Keep shared-hosting resource use small.
    pool: false,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return transporter;
}

async function sendViaResend(to: string, email: RenderedEmail) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.MAIL_FROM, to: [to], subject: email.subject, html: email.html, text: email.text }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    // Resend returns { name, message } on errors (e.g. unverified domain, invalid from address).
    const body = (await res.json().catch(() => null)) as { message?: string; name?: string } | null;
    throw new Error(`Resend ${res.status}: ${body?.message ?? body?.name ?? res.statusText}`);
  }
}

export async function getBrand(): Promise<Brand> {
  const s = await getPublicSettings();
  return {
    storeName: s['store.name'] || 'Sweet Computers and Communications',
    logoUrl: s['store.logoUrl'] ? absoluteUrl(s['store.logoUrl']) : '',
    supportEmail: s['contact.email'] || '',
    supportPhone: s['contact.phone'] || '',
    address: s['contact.address'] || '',
    appUrl: env.APP_URL,
  };
}

/** Test hook: captured emails when NODE_ENV=test. */
export const sentTestEmails: { to: string; template: string; email: RenderedEmail }[] = [];

/**
 * Sends synchronously within the request (no background worker on shared hosting).
 * Never throws: failures are logged to `email_logs` so admins can see them.
 * Without a provider: dev prints to console, production records "skipped" — never pretends success.
 */
export async function sendEmail(to: string, template: string, email: RenderedEmail): Promise<'sent' | 'skipped' | 'failed'> {
  if (isTest) {
    sentTestEmails.push({ to, template, email });
    return 'sent';
  }
  const provider = emailProvider();
  let status: 'sent' | 'skipped' | 'failed' = 'sent';
  let error: string | undefined;

  if (!provider) {
    status = 'skipped';
    error = 'Email not configured';
    if (!isProd) {
      logger.info({ to, template, subject: email.subject }, `[DEV EMAIL — not sent]\n${email.text}`);
    } else {
      logger.warn({ to, template }, 'email skipped: no email provider configured');
    }
  } else {
    try {
      if (provider === 'resend') await sendViaResend(to, email);
      else await smtpTransporter().sendMail({ from: env.MAIL_FROM || env.SMTP_USER, to, subject: email.subject, html: email.html, text: email.text });
    } catch (err) {
      status = 'failed';
      error = err instanceof Error ? err.message.slice(0, 1000) : String(err);
      logger.error({ err, to, template, provider }, 'email send failed');
    }
  }
  await prisma.emailLog
    .create({ data: { to, template, subject: email.subject.slice(0, 255), status, error } })
    .catch(() => undefined);
  return status;
}
