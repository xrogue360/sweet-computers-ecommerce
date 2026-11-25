/**
 * ⚠️  DEVELOPMENT-ONLY SEED — refuses to run when NODE_ENV=production.
 * Creates one test account per staff role and one test customer, all using
 * @dev.sweet.test addresses (a reserved test TLD) so they can never be mistaken
 * for real people. Password comes from DEV_SEED_PASSWORD in your local .env.
 * Also creates a clearly-labelled [SAMPLE] product catalog (prisma/sample-catalog.ts) with
 * fictional brands and illustrative prices so the storefront can be tested. No business details.
 */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { ROLES } from '../shared/permissions';
import { passwordSchema } from '../shared/schemas/auth';
import { refreshSampleDenormalized, seedSampleCatalog, seedSampleCommerce } from './sample-catalog';

const prisma = new PrismaClient();

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('seed:dev is development-only and refuses to run with NODE_ENV=production.');
  }
  const password = passwordSchema.parse(process.env.DEV_SEED_PASSWORD ?? '');
  const passwordHash = await bcrypt.hash(password, 10);

  const accounts: { email: string; first: string; roleKey: string | null }[] = [
    ...Object.entries(ROLES).map(([key, r]) => ({
      email: `${key.replace(/_/g, '.')}@dev.sweet.test`,
      first: `[DEV] ${r.name}`,
      roleKey: key,
    })),
    { email: 'customer@dev.sweet.test', first: '[DEV] Customer', roleKey: null },
  ];

  for (const a of accounts) {
    const role = a.roleKey ? await prisma.role.findUnique({ where: { key: a.roleKey } }) : null;
    if (a.roleKey && !role) throw new Error('Roles missing — run `npm run seed:base` first.');
    await prisma.user.upsert({
      where: { email: a.email },
      update: { roleId: role?.id ?? null },
      create: {
        email: a.email,
        passwordHash,
        firstName: a.first,
        lastName: 'Account',
        emailVerifiedAt: new Date(),
        roleId: role?.id ?? null,
      },
    });
    console.log(`✓ ${a.email}${a.roleKey ? ` (${a.roleKey})` : ' (customer)'}`);
  }
  await seedSampleCatalog(prisma);
  await refreshSampleDenormalized(prisma);
  await seedSampleCommerce(prisma);
  console.log('\nDEV accounts ready. Password = DEV_SEED_PASSWORD from your .env.');
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
