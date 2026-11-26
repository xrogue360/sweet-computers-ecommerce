import fs from 'node:fs';
import path from 'node:path';

/** Loads ../.env and points the app at TEST_DATABASE_URL. Refuses non-test databases. */
export function configureTestEnv() {
  const envFile = path.resolve(__dirname, '../../.env');
  if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL is required for server tests (see .env.example).');
  const dbName = new URL(url).pathname.replace(/^\//, '');
  if (!/test/i.test(dbName)) {
    throw new Error(`Refusing to run tests against "${dbName}": TEST_DATABASE_URL database name must contain "test".`);
  }
  process.env.DATABASE_URL = url;
  process.env.NODE_ENV = 'test';
  process.env.APP_URL = 'http://localhost:5173';
  process.env.SESSION_SECRET ||= 'test-secret-test-secret-test-secret-123456';
  // Tests never use a real email provider (emails are captured in sentTestEmails instead).
  process.env.SMTP_HOST = '';
  process.env.RESEND_API_KEY = '';
  process.env.TRUST_PROXY = 'false';
}
