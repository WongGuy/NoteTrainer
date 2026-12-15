// Builds the Rust detector to WebAssembly and copies it where Vite serves it.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
execFileSync('cargo', ['build', '--release', '--target', 'wasm32-unknown-unknown', '-p', 'nt-dsp-wasm'], {
  cwd: root,
  stdio: 'inherit',
});
mkdirSync(join(root, 'web/public'), { recursive: true });
copyFileSync(
  join(root, 'target/wasm32-unknown-unknown/release/nt_dsp_wasm.wasm'),
  join(root, 'web/public/nt_dsp.wasm'),
);
console.log('wrote web/public/nt_dsp.wasm');
