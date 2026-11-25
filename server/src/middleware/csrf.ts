import type { NextFunction, Request, Response } from 'express';
import { CSRF_COOKIE, CSRF_HEADER } from '@shared/api';
import { env, isProd } from '../config/env';
import { HttpError } from '../lib/errors';
import { randomToken, safeEqual } from '../lib/crypto';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Double-submit CSRF protection (on top of SameSite=Lax session cookies):
 *  - every response ensures a readable `sc_csrf` cookie exists;
 *  - unsafe requests must echo it in the `x-csrf-token` header;
 *  - if an Origin header is present it must match APP_URL.
 * Server-to-server endpoints (payment webhooks) are exempted by mounting them before this.
 */
export function csrf(req: Request, res: Response, next: NextFunction) {
  let token = req.cookies?.[CSRF_COOKIE] as string | undefined;
  if (!token || token.length < 20 || token.length > 100) {
    token = randomToken(24);
    res.cookie(CSRF_COOKIE, token, { httpOnly: false, secure: isProd, sameSite: 'lax', path: '/' });
    req.cookies = { ...req.cookies, [CSRF_COOKIE]: token };
  }
  if (SAFE.has(req.method)) return next();

  const origin = req.get('origin');
  if (origin && origin !== new URL(env.APP_URL).origin) {
    return next(new HttpError(403, 'CSRF_ORIGIN', 'Request origin not allowed.'));
  }
  const header = req.get(CSRF_HEADER);
  if (!header || !safeEqual(header, token)) {
    return next(new HttpError(403, 'CSRF_INVALID', 'Your session expired. Please refresh the page and try again.'));
  }
  next();
}
