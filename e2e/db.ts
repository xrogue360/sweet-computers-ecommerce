import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

/**
 * E2E-only access to the TEST database (never dev/prod). Used to stand in for clicking the
 * emailed verification link, which a browser test can't read.
 */
const envFile = path.join(__dirname, '..', '.env');
if (!process.env.TEST_DATABASE_URL && fs.existsSync(envFile)) process.loadEnvFile(envFile);
const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(new URL(url).pathname)) throw new Error('TEST_DATABASE_URL (database name containing "test") is required.');

const prisma = new PrismaClient({ datasources: { db: { url } } });

export async function markEmailVerified(email: string) {
  await prisma.user.update({ where: { email: email.toLowerCase() }, data: { emailVerifiedAt: new Date() } });
}
