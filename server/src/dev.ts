/**
 * Local development entry. The Vite dev server owns PORT (5173) and proxies /api to the
 * API, so the API always listens on API_PORT (default 4000) regardless of PORT.
 * (index.ts reads the environment at import time, hence the require after setting it.)
 */
process.env.PORT = process.env.API_PORT || '4000';
// eslint-disable-next-line @typescript-eslint/no-require-imports
require('./index');
