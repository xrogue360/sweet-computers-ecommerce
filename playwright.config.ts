import { defineConfig, devices } from '@playwright/test';

/**
 * E2E tests run against the PRODUCTION build served by Express (same as cPanel):
 *   npm run build && npm run test:e2e
 * The server uses TEST_DATABASE_URL (see e2e/server.cjs) — never the dev or production DB.
 */
const PORT = 4173;

export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/global-setup.cjs',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  // Set PW_CHANNEL=chrome (or msedge) to use an installed browser instead of `npx playwright install chromium`.
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure', channel: process.env.PW_CHANNEL || undefined },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel: process.env.PW_CHANNEL || undefined } },
    { name: 'mobile', use: { ...devices['Pixel 7'], channel: process.env.PW_CHANNEL || undefined } },
  ],
  webServer: {
    command: `node e2e/server.cjs ${PORT}`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
