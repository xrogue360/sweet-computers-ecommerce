import { Router } from 'express';
import { PERMISSIONS } from '@shared/permissions';
import { requirePermission, requireStaff } from '../../auth/middleware';
import { prisma } from '../../lib/prisma';
import { adminCatalogRouter } from './catalog';
import { adminOpsRouter } from './operations';
import { adminMarketingRouter } from './marketing';
import { adminContentRouter } from './content';
import { adminReportsRouter } from './reports';
import { adminOrdersRouter } from './orders';

/**
 * /api/admin — every route requires a staff role; individual routes add granular
 * permission checks. Feature modules (products, orders, ...) mount here in later phases.
 */
export const adminRouter = Router();
adminRouter.use(requireStaff);
adminRouter.use(adminCatalogRouter);
adminRouter.use(adminOpsRouter);
adminRouter.use(adminMarketingRouter);
adminRouter.use(adminContentRouter);
adminRouter.use(adminReportsRouter);
adminRouter.use(adminOrdersRouter);

/** Who am I + what can I do (drives the admin navigation). */
adminRouter.get('/session', (req, res) => {
  res.json({ user: req.user });
});

/** Roles and their permissions (read-only in Phase 1; editing arrives with Staff management). */
adminRouter.get('/roles', requirePermission('staff.manage'), async (_req, res) => {
  const roles = await prisma.role.findMany({
    orderBy: { createdAt: 'asc' },
    include: { permissions: { include: { permission: true } }, _count: { select: { users: true } } },
  });
  res.json({
    roles: roles.map((r) => ({
      key: r.key,
      name: r.name,
      description: r.description,
      staffCount: r._count.users,
      permissions: r.permissions.map((p) => p.permission.key),
    })),
    permissionCatalog: PERMISSIONS,
  });
});

/** Recent audit events (sensitive-action trail). */
adminRouter.get('/audit-logs', requirePermission('audit.read'), async (req, res) => {
  const take = Math.min(Number(req.query.limit) || 50, 200);
  const logs = await prisma.auditLog.findMany({
    orderBy: { createdAt: 'desc' },
    take,
    include: { actor: { select: { email: true, firstName: true, lastName: true } } },
  });
  res.json({ logs });
});
