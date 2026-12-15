import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Chrome's fake microphone plays this file on a loop: an A2 pluck every 500 ms.
export default function globalSetup() {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  mkdirSync(`${root}/.e2e`, { recursive: true });
  execFileSync('cargo', ['run', '--release', '-q', '-p', 'nt-dsp', '--example', 'make_wav', '--', '.e2e/fake-mic.wav', '500', '45'], {
    cwd: root,
    stdio: 'inherit',
  });
}
