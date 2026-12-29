import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { recorderPlugin } from './server/plugin';

const app = fileURLToPath(new URL('../..', import.meta.url)).replace(/[\\/]$/, '');

if (!existsSync(`${app}/web/public/nt_dsp.wasm`)) execFileSync('node', ['scripts/build-wasm.mjs'], { cwd: app, stdio: 'inherit' });

// Local only: there is no build of this tool, and nothing of it is in the app's.
export default defineConfig({
  root: `${app}/web`,
  cacheDir: `${app}/node_modules/.vite-chord-recorder`,
  appType: 'custom',
  plugins: [recorderPlugin(app), svelte({ configFile: `${app}/svelte.config.js` })],
  server: {
    port: 5191,
    strictPort: true,
    // A reload would cut a recording short.
    hmr: false,
    fs: { allow: [app] },
  },
});
