/**
 * cPanel / Passenger startup file.
 * In "Setup Node.js App" set: Application root = this folder, Application startup file = app.js.
 * Loads .env only if present (on cPanel, prefer the Environment variables panel).
 */
const fs = require('node:fs');
const path = require('node:path');

const envFile = path.join(__dirname, '.env');
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envFile);
}
process.env.NODE_ENV = process.env.NODE_ENV || 'production';

require('./server/dist/index.js');
