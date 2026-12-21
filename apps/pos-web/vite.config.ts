import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * Statischer Build der Kassen-App (DEC-061): keine Inline-Skripte, damit die Bridge eine strenge
 * Content-Security-Policy setzen kann. Workspace-Pakete werden über die "source"-Condition aus src gebaut.
 */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { conditions: ['source', 'module', 'browser', 'development|production'] },
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: false, modulePreload: { polyfill: false }, assetsInlineLimit: 0, target: 'es2022' },
  server: { proxy: { '/lan': { target: 'http://127.0.0.1:8443', ws: true } } },
});
