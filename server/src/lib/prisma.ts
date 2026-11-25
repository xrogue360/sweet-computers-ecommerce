import { PrismaClient } from '@prisma/client';
import { isProd } from '../config/env';

/**
 * One PrismaClient per process. The pool size comes from DATABASE_URL's
 * `connection_limit` (keep it small — e.g. 5 — on shared hosting where MySQL
 * caps connections per cPanel user).
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: isProd ? ['error'] : ['error', 'warn'],
  });

if (!isProd) globalForPrisma.prisma = prisma;
