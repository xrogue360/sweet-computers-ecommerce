import { Router } from 'express';
import { env, paystackMode } from '../config/env';
import { prisma } from '../lib/prisma';
import { emailProvider } from '../services/email/mailer';

export const systemRouter = Router();

/** Liveness + DB connectivity. Used by deployment smoke checks. */
systemRouter.get('/health', async (_req, res) => {
  let db: 'ok' | 'error' = 'ok';
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    db = 'error';
  }
  res.status(db === 'ok' ? 200 : 503).json({
    status: db === 'ok' ? 'ok' : 'degraded',
    db,
    // Integration readiness flags — reported honestly, no secrets exposed.
    integrations: {
      paystack: paystackMode(),
      smtp: emailProvider() ? 'configured' : 'unconfigured',
      email: emailProvider() ?? 'unconfigured',
      media: env.CLOUDINARY_CLOUD_NAME ? 'configured' : 'unconfigured',
    },
    time: new Date().toISOString(),
  });
});

/** robots.txt — private, checkout and admin areas are excluded from indexing. */
export function robotsTxt(): string {
  return [
    'User-agent: *',
    'Disallow: /admin',
    'Disallow: /account',
    'Disallow: /checkout',
    'Disallow: /cart',
    'Disallow: /api/',
    'Disallow: /login',
    'Disallow: /register',
    'Disallow: /reset-password',
    'Disallow: /verify-email',
    'Disallow: /forgot-password',
    'Disallow: /order/',
    'Disallow: /newsletter/',
    `Sitemap: ${env.APP_URL}/sitemap.xml`,
    '',
  ].join('\n');
}
