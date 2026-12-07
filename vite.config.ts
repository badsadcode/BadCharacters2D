/// <reference types="vitest" />
import { defineConfig } from 'vite';

// GitHub Pages serves the site from /<repo>/; a relative base works for any repo name.
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
  worker: { format: 'es' },
  server: { host: true },
  // the vendored BadCharacters (and its BadGun) keep their own test suites in their own repos
  test: { exclude: ['**/node_modules/**', 'vendor/**'], testTimeout: 120000 },
});
