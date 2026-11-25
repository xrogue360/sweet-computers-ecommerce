import { defineConfig } from 'tsup';

// Bundles the API (and ../shared) into a single CommonJS file, which cPanel's
// Passenger-based "Setup Node.js App" can load directly. node_modules stay external.
export default defineConfig({
  entry: { index: 'src/index.ts' },
  format: ['cjs'],
  platform: 'node',
  target: 'node20',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  splitting: false,
  skipNodeModulesBundle: true,
});
