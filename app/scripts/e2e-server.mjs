// The site for end-to-end tests: production build, served with its API by
// `wrangler dev` on :8788, with a fresh local database each run.
import { execFileSync, spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const win = process.platform === 'win32';
const opts = { cwd: root, stdio: 'inherit', shell: win };
const npx = win ? 'npx.cmd' : 'npx';
const state = '.wrangler/e2e';

execFileSync(win ? 'npm.cmd' : 'npm', ['run', 'build'], opts);
rmSync(join(root, state), { recursive: true, force: true });
execFileSync(npx, ['wrangler', 'd1', 'migrations', 'apply', 'notetrainer', '--local', '--persist-to', state], opts);
const server = spawn(npx, ['wrangler', 'dev', '--port', '8788', '--persist-to', state], opts);
const stop = () => server.kill();
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
server.on('exit', (code) => process.exit(code ?? 0));
