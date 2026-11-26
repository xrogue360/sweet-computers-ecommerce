import { createApp } from './app';
import { env, isProd } from './config/env';
import { logger } from './lib/logger';
import { prisma } from './lib/prisma';

const app = createApp();

// cPanel "Setup Node.js App" runs apps under either:
//  - Phusion Passenger, which defines a global `PhusionPassenger` and intercepts listen('passenger'), or
//  - LiteSpeed's lsnode (e.g. HorganHost), which sets LSNODE_SOCKET / process.title "lsnode:…" and
//    replaces http.Server.listen so the port number passed is ignored.
// Otherwise the host must supply PORT. The 4000 fallback is for local development only.
const underPassenger = typeof (globalThis as { PhusionPassenger?: unknown }).PhusionPassenger !== 'undefined';
const underLiteSpeed = Boolean(process.env.LSNODE_SOCKET) || process.title.startsWith('lsnode');
function resolvePort(): number | string {
  if (env.PORT) return env.PORT;
  if (underPassenger) return 'passenger';
  if (underLiteSpeed) return 3000; // ignored by lsnode, which binds its own socket
  if (!isProd) return 4000;
  throw new Error('PORT is not set and the app is not running under Passenger. Set PORT or use cPanel "Setup Node.js App".');
}
const port = resolvePort();
const server = app.listen(port as number, () => {
  const addr = server.address();
  logger.info({ port: typeof addr === 'object' && addr ? addr.port : addr, env: env.NODE_ENV }, 'API listening');
});

// Passenger/cPanel restarts processes freely — close DB connections cleanly.
let shuttingDown = false;
function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'shutting down');
  server.close(() => {
    prisma.$disconnect().finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(0), 8000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (err) => logger.error({ err }, 'unhandledRejection'));
