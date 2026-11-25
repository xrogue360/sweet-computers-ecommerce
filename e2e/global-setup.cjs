/**
 * Prepares the TEST database for e2e runs: non-destructive migrations, base seed and the
 * development [SAMPLE] catalog (so the storefront has products to browse).
 */
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

module.exports = async function globalSetup() {
  const root = path.join(__dirname, '..');
  const envFile = path.join(root, '.env');
  if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
  const url = process.env.TEST_DATABASE_URL;
  if (!url || !/test/i.test(new URL(url).pathname)) {
    throw new Error('TEST_DATABASE_URL (database name containing "test") is required for e2e tests.');
  }
  const env = { ...process.env, DATABASE_URL: url, NODE_ENV: 'test' };
  for (const cmd of ['npx prisma migrate deploy', 'npx tsx prisma/seed-base.ts', 'npx tsx prisma/seed-dev.ts']) {
    execSync(cmd, { cwd: root, env, stdio: 'pipe' });
  }
};
