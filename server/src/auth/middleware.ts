import type { NextFunction, Request, Response } from 'express';
import type { PermissionKey } from '@shared/permissions';
import type { SessionUser } from '@shared/schemas/auth';
import { forbidden, unauthorized } from '../lib/errors';
import { resolveSession } from './session';

declare module 'express-serve-static-core' {
  interface Request {
    user?: SessionUser | null;
  }
}

/** Attaches `req.user` (or null) for every API request. */
export async function attachUser(req: Request, _res: Response, next: NextFunction) {
  req.user = await resolveSession(req);
  next();
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(unauthorized());
  next();
}

/** Requires the signed-in user to hold ALL listed permissions. Enforced server-side on every call. */
export function requirePermission(...perms: PermissionKey[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(unauthorized());
    const granted = new Set(req.user.permissions);
    if (!perms.every((p) => granted.has(p))) return next(forbidden());
    next();
  };
}

/** Any staff role (at least one permission) — gate for the /api/admin router. */
export function requireStaff(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(unauthorized());
  if (req.user.permissions.length === 0) return next(forbidden());
  next();
}
