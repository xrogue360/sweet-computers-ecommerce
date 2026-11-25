import { execSync } from 'node:child_process';
import path from 'node:path';
import { configureTestEnv } from './testEnv';

/**
 * Brings the MySQL TEST database up to the latest migrations (non-destructive
 * `migrate deploy`) and applies the idempotent base seed. Tests create uniquely
 * named records, so no database wipe is needed between runs.
 */
export default function setup() {
  configureTestEnv();
  const root = path.resolve(__dirname, '../..');
  const opts = { cwd: root, stdio: 'pipe' as const, env: process.env };
  execSync('npx prisma migrate deploy', opts);
  execSync('npx tsx prisma/seed-base.ts', opts);
}
