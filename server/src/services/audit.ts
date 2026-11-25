import type { Request } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';

/** Records a sensitive action. Never throws — auditing must not break the user's request. */
export async function audit(
  req: Request | null,
  action: string,
  opts: { actorId?: string | null; entityType?: string; entityId?: string; metadata?: Prisma.InputJsonValue } = {},
) {
  try {
    await prisma.auditLog.create({
      data: {
        action,
        actorId: opts.actorId ?? req?.user?.id ?? null,
        entityType: opts.entityType,
        entityId: opts.entityId,
        metadata: opts.metadata,
        ipAddress: req?.ip?.slice(0, 64),
      },
    });
  } catch (err) {
    logger.error({ err, action }, 'audit log write failed');
  }
}
