import type { AuthTokenType } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { hashToken, randomToken } from '../lib/crypto';

const TTL_MS: Record<AuthTokenType, number> = {
  EMAIL_VERIFICATION: 48 * 60 * 60 * 1000,
  PASSWORD_RESET: 60 * 60 * 1000,
};

/** Issues a single-use token, invalidating earlier unused tokens of the same type. Returns the raw token. */
export async function issueAuthToken(userId: string, type: AuthTokenType, ttlMs?: number): Promise<string> {
  const token = randomToken();
  await prisma.$transaction([
    prisma.authToken.updateMany({ where: { userId, type, usedAt: null }, data: { usedAt: new Date() } }),
    prisma.authToken.create({
      data: { userId, type, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + (ttlMs ?? TTL_MS[type])) },
    }),
  ]);
  return token;
}

/**
 * Atomically consumes a token. Returns the userId, or null if the token is unknown,
 * expired or already used. The conditional updateMany makes double-use impossible.
 */
export async function consumeAuthToken(token: string, type: AuthTokenType): Promise<string | null> {
  const tokenHash = hashToken(token);
  const row = await prisma.authToken.findUnique({ where: { tokenHash } });
  if (!row || row.type !== type) return null;
  const { count } = await prisma.authToken.updateMany({
    where: { id: row.id, usedAt: null, expiresAt: { gt: new Date() } },
    data: { usedAt: new Date() },
  });
  return count === 1 ? row.userId : null;
}
