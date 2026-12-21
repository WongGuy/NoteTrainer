import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { reviewPlugin } from './server/plugin';

const app = fileURLToPath(new URL('../..', import.meta.url)).replace(/[\\/]$/, '');

// Local only: there is no build of this tool, and nothing of it is in the app's.
export default defineConfig({
  root: `${app}/web`,
  cacheDir: `${app}/node_modules/.vite-ai-review`,
  appType: 'custom',
  plugins: [reviewPlugin(app), svelte({ configFile: `${app}/svelte.config.js` })],
  server: {
    port: 5190,
    strictPort: true,
    // The review reloads the preview itself, after it changes a file.
    hmr: false,
    fs: { allow: [app] },
  },
});
