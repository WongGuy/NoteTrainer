// Local development: the Worker (API + local D1) on :8787 and Vite on :5173,
// which proxies /api to the Worker. Open http://localhost:5173.
// --persist-to <folder>: another local database than the usual one (see dev-prod.mjs).
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const opts = { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' };

const at = process.argv.indexOf('--persist-to');
const persist = at > 0 ? ['--persist-to', process.argv[at + 1]] : [];

if (!existsSync(join(root, 'web/public/nt_dsp.wasm'))) execFileSync('node', ['scripts/build-wasm.mjs'], opts);
mkdirSync(join(root, 'dist'), { recursive: true }); // wrangler needs the assets folder to exist
execFileSync(npx, ['wrangler', 'd1', 'migrations', 'apply', 'notetrainer', '--local', ...persist], opts);

const procs = [
  spawn(npx, ['wrangler', 'dev', '--port', '8787', ...persist], opts),
  spawn(npx, ['vite', '--port', '5173', '--strictPort'], opts),
];
const stop = () => procs.forEach((p) => p.kill());
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
procs.forEach((p) => p.on('exit', stop));
