import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { tooMany } from '../lib/errors';
import { logger } from '../lib/logger';

interface Options {
  /** Bucket namespace, e.g. "login-ip". */
  name: string;
  windowSeconds: number;
  max: number;
  /** Derive the limiting key; return null to skip limiting for this request. */
  key?: (req: Request) => string | null;
}

/**
 * Durable fixed-window rate limiter stored in MySQL (`rate_limit_buckets`).
 * Survives Passenger restarts and works across multiple app processes, with no Redis.
 * Limitations: fixed windows allow up to 2×max in a burst spanning a boundary, and each
 * limited request costs two small queries. Old buckets are pruned opportunistically.
 */
export function rateLimit(opts: Options) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const raw = opts.key ? opts.key(req) : (req.ip ?? 'unknown');
    if (raw === null) return next();
    const key = `${opts.name}:${raw}`.slice(0, 191);
    const windowMs = opts.windowSeconds * 1000;
    const windowStart = new Date(Math.floor(Date.now() / windowMs) * windowMs);

    try {
      await prisma.$executeRaw`
        INSERT INTO rate_limit_buckets (\`key\`, windowStart, count) VALUES (${key}, ${windowStart}, 1)
        ON DUPLICATE KEY UPDATE count = count + 1`;
      const rows = await prisma.$queryRaw<{ count: number }[]>`
        SELECT count FROM rate_limit_buckets WHERE \`key\` = ${key} AND windowStart = ${windowStart}`;
      const count = Number(rows[0]?.count ?? 0);

      if (Math.random() < 0.01) {
        prisma.rateLimitBucket
          .deleteMany({ where: { windowStart: { lt: new Date(Date.now() - 24 * 3600 * 1000) } } })
          .catch(() => undefined);
      }

      res.setHeader('RateLimit-Limit', String(opts.max));
      res.setHeader('RateLimit-Remaining', String(Math.max(0, opts.max - count)));
      if (count > opts.max) {
        const retry = Math.ceil((windowStart.getTime() + windowMs - Date.now()) / 1000);
        res.setHeader('Retry-After', String(Math.max(retry, 1)));
        return next(tooMany());
      }
    } catch (err) {
      // Fail open: a rate-limiter DB hiccup must not take checkout or login down.
      logger.warn({ err, key }, 'rate limiter unavailable');
    }
    next();
  };
}

/** Normalised email from the JSON body, for per-account limits. */
export const bodyEmailKey = (req: Request) => {
  const email = (req.body as { email?: unknown } | undefined)?.email;
  return typeof email === 'string' ? email.trim().toLowerCase().slice(0, 150) : null;
};
