/**
 * Starts the built app (server/dist + client/dist) for Playwright, pointed at the TEST database.
 * Mirrors the production start path, but over http://localhost so cookies work without TLS.
 */
const fs = require('node:fs');
const path = require('node:path');

const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
if (!process.env.TEST_DATABASE_URL || !/test/i.test(new URL(process.env.TEST_DATABASE_URL).pathname)) {
  throw new Error('TEST_DATABASE_URL (database name containing "test") is required for e2e tests.');
}
const port = process.argv[2] || '4173';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.NODE_ENV = 'development'; // http cookies on localhost; build artefacts are still production builds
process.env.PORT = port;
process.env.APP_URL = `http://localhost:${port}`;
process.env.SMTP_HOST = '';
process.env.LOG_LEVEL = 'warn';

require('../server/dist/index.js');
