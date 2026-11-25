/**
 * Create (or promote) a Super Admin account. Safe for production.
 *
 *   ADMIN_EMAIL=owner@example.com ADMIN_PASSWORD='...' ADMIN_FIRST_NAME=Jane ADMIN_LAST_NAME=Doe npm run admin:create
 *
 * - If the email doesn't exist, the user is created with the given password and marked verified.
 * - If it exists, the user is promoted to super_admin; the password is NOT changed.
 * Run `npm run seed:base` first so the roles exist.
 */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { passwordSchema, emailSchema } from '../shared/schemas/auth';

const prisma = new PrismaClient();

async function main() {
  const email = emailSchema.parse(process.env.ADMIN_EMAIL ?? '');
  const role = await prisma.role.findUnique({ where: { key: 'super_admin' } });
  if (!role) throw new Error('Role super_admin missing — run `npm run seed:base` first.');

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    await prisma.user.update({ where: { id: existing.id }, data: { roleId: role.id } });
    console.log(`✓ Promoted existing user ${email} to Super Admin (password unchanged).`);
  } else {
    const password = passwordSchema.parse(process.env.ADMIN_PASSWORD ?? '');
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: await bcrypt.hash(password, 12),
        firstName: process.env.ADMIN_FIRST_NAME || 'Store',
        lastName: process.env.ADMIN_LAST_NAME || 'Owner',
        emailVerifiedAt: new Date(),
        roleId: role.id,
      },
    });
    console.log(`✓ Created Super Admin ${user.email}.`);
  }
  await prisma.auditLog.create({ data: { action: 'staff.super_admin.cli', entityType: 'user', metadata: { email } } });
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
