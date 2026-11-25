import fs from 'node:fs';
import path from 'node:path';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { env, isProd } from './config/env';
import { attachUser } from './auth/middleware';
import { csrf } from './middleware/csrf';
import { apiNotFound, errorHandler } from './middleware/errorHandler';
import { accountRouter } from './routes/account';
import { adminRouter } from './routes/admin';
import { authRouter } from './routes/auth';
import { publicRouter } from './routes/catalog';
import { robotsTxt, systemRouter } from './routes/system';
import { catalogRouter } from './routes/products';
import { homeRouter } from './routes/home';
import { cartRouter } from './routes/cart';
import { ordersRouter, webhooksRouter } from './routes/orders';
import { engageRouter } from './routes/engage';
import { metaForPath, renderIndexHtml, sitemapXml } from './services/seo';
import { uploadDir } from './services/media';
import { logger } from './lib/logger';

function resolveClientDist(): string | null {
  const candidates = [
    env.CLIENT_DIST,
    path.resolve(__dirname, '../../client/dist'), // server/dist/index.js → client/dist
    path.resolve(process.cwd(), 'client/dist'),
  ].filter(Boolean) as string[];
  return candidates.find((p) => fs.existsSync(path.join(p, 'index.html'))) ?? null;
}

export function createApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  // Behind cPanel's Apache/LiteSpeed proxy: needed for correct req.ip, secure cookies.
  if (env.TRUST_PROXY) app.set('trust proxy', 1);

  // One address only: www.<domain> ↔ <domain> redirects to the host in APP_URL. Besides SEO
  // (no duplicate pages), this matters because the CSRF check only accepts APP_URL's origin,
  // so forms would fail on the other host.
  if (isProd) {
    const canonical = new URL(env.APP_URL);
    const host = canonical.hostname.toLowerCase();
    const twin = host.startsWith('www.') ? host.slice(4) : `www.${host}`;
    app.use((req, res, next) => {
      if (req.hostname.toLowerCase() !== twin) return next();
      res.redirect(req.method === 'GET' || req.method === 'HEAD' ? 301 : 308, canonical.origin + req.originalUrl);
    });
  }

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'default-src': ["'self'"],
          'script-src': ["'self'", 'https://js.paystack.co'],
          'style-src': ["'self'", "'unsafe-inline'"],
          'font-src': ["'self'", 'data:'],
          // Admins may paste product/banner/logo image URLs from any HTTPS host, so images allow https:.
          'img-src': ["'self'", 'data:', 'blob:', 'https:'],
          'connect-src': ["'self'", 'https://api.paystack.co', 'https://api.cloudinary.com'],
          'frame-src': ['https://checkout.paystack.com', 'https://js.paystack.co'],
          'media-src': ["'self'", 'https://res.cloudinary.com'],
          'upgrade-insecure-requests': isProd ? [] : null,
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );
  // Browser features the store never uses are switched off.
  app.use((_req, res, next) => {
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), usb=(), payment=()');
    next();
  });
  app.use(compression());
  app.use(cookieParser());

  // Payment webhooks are mounted HERE — before JSON parsing and CSRF — so the raw body is
  // available for signature verification (they are authenticated by signature instead).
  app.use('/api', webhooksRouter);

  // Small JSON bodies everywhere, except the admin CSV import which carries a file's text.
  const smallJson = express.json({ limit: '200kb' });
  const importJson = express.json({ limit: '3mb' });
  app.use('/api', (req, res, next) => (req.path === '/admin/products/import' ? importJson : smallJson)(req, res, next));
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', csrf);
  app.use('/api', attachUser);

  app.use('/api', systemRouter);
  app.use('/api', publicRouter);
  app.use('/api', catalogRouter);
  app.use('/api', homeRouter);
  app.use('/api', cartRouter);
  app.use('/api', ordersRouter);
  app.use('/api', engageRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/account', accountRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api', apiNotFound);

  app.get('/robots.txt', (_req, res) => res.type('text/plain').send(robotsTxt()));
  app.get('/sitemap.xml', async (_req, res) => {
    res.set('Cache-Control', 'public, max-age=3600');
    res.type('application/xml').send(await sitemapXml());
  });

  // Uploaded images (random file names, never overwritten → cache for a year). Other sites,
  // email clients and link previews may load them, so allow cross-origin embedding.
  app.use(
    '/uploads',
    (_req, res, next) => {
      res.set('Cross-Origin-Resource-Policy', 'cross-origin');
      next();
    },
    express.static(uploadDir(), { immutable: true, maxAge: '1y', fallthrough: false, index: false, dotfiles: 'deny' }),
  );

  // Serve the built React SPA (single-domain deployment). Hashed assets are cached long-term;
  // every other non-API GET falls back to index.html so client-side routes survive refresh.
  const dist = resolveClientDist();
  if (dist) {
    app.use(
      '/assets',
      express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }),
    );
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    const template = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
    app.get(/^(?!\/api\/).*/, async (req, res) => {
      res.set('Cache-Control', 'no-cache');
      let meta;
      try {
        meta = await metaForPath(req.path);
      } catch (err) {
        // Meta is an enhancement — never fail the page because of it.
        logger.warn({ err, path: req.path }, 'meta injection failed');
        return res.type('html').send(template);
      }
      res.status(meta.status ?? 200).type('html').send(renderIndexHtml(template, meta, req.path));
    });
  }

  app.use(errorHandler);
  return app;
}
