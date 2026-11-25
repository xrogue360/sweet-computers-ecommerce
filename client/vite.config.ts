import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
      '@shared': path.resolve(import.meta.dirname, '../shared'),
    },
  },
  server: {
    port: 5173,
    // Same-origin in dev so cookies + CSRF behave exactly like production.
    proxy: { '/api': 'http://localhost:4000', '/robots.txt': 'http://localhost:4000', '/uploads': 'http://localhost:4000' },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (/react-dom|react-router|scheduler/.test(id) || /[\\/]react[\\/]/.test(id)) return 'react';
            if (/framer-motion/.test(id)) return 'motion';
            if (/@tanstack|zod|react-hook-form|@hookform/.test(id)) return 'data';
          }
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}'],
    setupFiles: ['tests/setup.ts'],
  },
} as import('vite').UserConfig);
