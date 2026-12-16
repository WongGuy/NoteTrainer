import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

// End-to-end tests run the real site (built, served by `wrangler dev` with a
// throwaway database) in Chrome, with two pretend guitars:
//  - the helper's fake ASIO device, which the tests pluck over its WebSocket;
//  - Chrome's fake microphone, playing a synthesized WAV.
export const SITE = 'http://localhost:8788';
export const HELPER_PORT = 8767;
const MIC_WAV = fileURLToPath(new URL('./.e2e/fake-mic.wav', import.meta.url));

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  workers: 1, // one fake guitar, one database
  globalSetup: './tests/e2e/global-setup.ts',
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: SITE, channel: 'chrome', trace: 'retain-on-failure' },
  projects: [
    { name: 'helper', testMatch: /helper\.spec\.ts/ },
    { name: 'account', testMatch: /account\.spec\.ts/ },
    {
      name: 'mic',
      testMatch: /mic\.spec\.ts/,
      use: {
        launchOptions: {
          args: [
            '--use-fake-ui-for-media-stream',
            '--use-fake-device-for-media-stream',
            `--use-file-for-fake-audio-capture=${MIC_WAV}`,
            '--autoplay-policy=no-user-gesture-required',
          ],
        },
      },
    },
  ],
  webServer: [
    {
      command: 'node scripts/e2e-server.mjs',
      url: `${SITE}/api/me`,
      reuseExistingServer: !process.env.CI,
      timeout: 240_000,
      stdout: 'ignore',
    },
    {
      command: `cargo run -p nt-helper --no-default-features -- --fake-device --port ${HELPER_PORT} --allow-origin ${SITE}`,
      port: HELPER_PORT,
      reuseExistingServer: false,
      timeout: 600_000,
    },
  ],
});
