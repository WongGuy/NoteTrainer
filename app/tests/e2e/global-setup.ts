import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// What Chrome's fake microphone plays, on a loop: an A2 pluck every 500 ms, and for
// calibration the open strings from the lowest, 800 ms each, then 10 s of quiet.
const WAVS = {
  'fake-mic': [500, 45],
  'fake-strings': [800, 40, 45, 50, 55, 59, 64, ...Array(13).fill(0)],
};
export default function globalSetup() {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  mkdirSync(`${root}/.e2e`, { recursive: true });
  for (const [name, args] of Object.entries(WAVS))
    execFileSync('cargo', ['run', '--release', '-q', '-p', 'nt-dsp', '--example', 'make_wav', '--', `.e2e/${name}.wav`, ...args.map(String)], {
      cwd: root,
      stdio: 'inherit',
    });
}
