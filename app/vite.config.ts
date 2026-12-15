import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { fileURLToPath } from 'node:url';
import { capturePlugin } from './scripts/capture-plugin.mjs';

export default defineConfig({
  root: fileURLToPath(new URL('./web', import.meta.url)),
  // The Svelte config sits next to this file, not in web/.
  plugins: [svelte({ configFile: '../svelte.config.js' }), capturePlugin(fileURLToPath(new URL('.', import.meta.url)))],
  build: { outDir: '../dist', emptyOutDir: true, target: 'es2022' },
  server: {
    port: 5173,
    // Keep the Host header (no changeOrigin) so the Worker's same-origin check sees
    // the page's own origin, localhost:5173. The string shorthand would rewrite it.
    proxy: { '/api': { target: 'http://127.0.0.1:8787', changeOrigin: false } },
  },
  test: { root: '.', include: ['tests/**/*.test.ts'] },
});
