import type { Request, Response } from 'express';
import type { Prisma } from '@prisma/client';
import type { SessionUser } from '@shared/schemas/auth';
import { SESSION_COOKIE } from '@shared/api';
import { env, isProd } from '../config/env';
import { prisma } from '../lib/prisma';
import { hashToken, randomToken } from '../lib/crypto';

const DAY = 24 * 60 * 60 * 1000;
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export const userWithRole = {
  role: { include: { permissions: { include: { permission: true } } } },
} as const;

type UserWithRole = Prisma.UserGetPayload<{ include: typeof userWithRole }>;

export function toSessionUser(u: UserWithRole): SessionUser {
  return {
    id: u.id,
    email: u.email,
    firstName: u.firstName,
    lastName: u.lastName,
    phone: u.phone,
    emailVerified: u.emailVerifiedAt !== null,
    role: u.role ? { key: u.role.key, name: u.role.name } : null,
    permissions: u.role ? u.role.permissions.map((rp) => rp.permission.key) : [],
  };
}

function cookieOptions(expires: Date) {
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax' as const,
    path: '/',
    expires,
  };
}

/** Creates a session row and sets the cookie. Always call after a successful login (rotates the session). */
export async function createSession(req: Request, res: Response, userId: string) {
  const old = req.cookies?.[SESSION_COOKIE] as string | undefined;
  if (old) await prisma.session.deleteMany({ where: { tokenHash: hashToken(old) } });

  const token = randomToken();
  const expiresAt = new Date(Date.now() + env.SESSION_TTL_DAYS * DAY);
  await prisma.session.create({
    data: {
      tokenHash: hashToken(token),
      userId,
      expiresAt,
      ipAddress: req.ip?.slice(0, 64),
      userAgent: req.get('user-agent')?.slice(0, 255),
    },
  });
  res.cookie(SESSION_COOKIE, token, cookieOptions(expiresAt));
}

export async function destroySession(req: Request, res: Response) {
  const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
  if (token) await prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

/** Revoke every session for a user, optionally keeping the current one (after password change). */
export async function destroyAllSessions(userId: string, keepToken?: string) {
  await prisma.session.deleteMany({
    where: { userId, ...(keepToken ? { NOT: { tokenHash: hashToken(keepToken) } } : {}) },
  });
}

/**
 * Resolves the user from the session cookie. Expired sessions are deleted lazily
 * (no cron needed). `lastSeenAt` is only written every few minutes to save queries.
 */
export async function resolveSession(req: Request): Promise<SessionUser | null> {
  const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
  if (!token || token.length > 128) return null;

  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: { include: userWithRole } },
  });
  if (!session) return null;
  // Unverified accounts never count as signed in (sessions from before verification was required).
  if (session.expiresAt < new Date() || !session.user.isActive || !session.user.emailVerifiedAt) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => undefined);
    return null;
  }
  if (Date.now() - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
    await prisma.session
      .update({ where: { id: session.id }, data: { lastSeenAt: new Date() } })
      .catch(() => undefined);
  }
  return toSessionUser(session.user);
}
