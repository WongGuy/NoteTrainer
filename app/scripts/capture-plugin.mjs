// Dev-server-only debug capture (vite serve, never in a build). The page, opened
// with ?capture, posts here and each session lands in app/debug-captures/<stamp>/:
//   events.jsonl  every detector event, drill outcome and marker, one JSON per line
//   audio-<n>.wav the raw input channel the detector heard (32-bit float, mono),
//                 one file per audio start; sample index = the detector's onsetFrame,
//                 so it replays 1:1 with
//                 `cargo run -p nt-dsp --release --example replay_wav -- audio-1.wav`
import { appendFileSync, closeSync, existsSync, fstatSync, mkdirSync, openSync, writeFileSync, writeSync } from 'node:fs';
import { join } from 'node:path';

const dir = (root, id) => join(root, 'debug-captures', id.replace(/[^\w-]/g, ''));

/** @returns {Promise<Buffer>} */
export function body(req) {
  return new Promise((resolve, reject) => {
    const parts = [];
    req.on('data', (c) => parts.push(c));
    req.on('end', () => resolve(Buffer.concat(parts)));
    req.on('error', reject);
  });
}

function wavHeader(sampleRate, dataBytes) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + dataBytes, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(3, 20); // IEEE float
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate * 4, 28);
  h.writeUInt16LE(4, 32);
  h.writeUInt16LE(32, 34);
  h.write('data', 36);
  h.writeUInt32LE(dataBytes, 40);
  return h;
}

/** Add 32-bit float samples to a mono WAV file, made if it isn't there. It is complete after every call. */
export function appendWav(path, sampleRate, data) {
  if (!existsSync(path)) writeFileSync(path, wavHeader(sampleRate, 0));
  appendFileSync(path, data);
  const fd = openSync(path, 'r+');
  try {
    writeSync(fd, wavHeader(sampleRate, fstatSync(fd).size - 44), 0, 44, 0);
  } finally {
    closeSync(fd);
  }
}

export function capturePlugin(appRoot) {
  return {
    name: 'nt-debug-capture',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__capture', async (req, res) => {
        try {
          const url = new URL(req.url, 'http://x');
          const [, id, what] = url.pathname.split('/');
          if (!id || req.method !== 'POST') throw new Error('bad request');
          const d = dir(appRoot, id);
          mkdirSync(d, { recursive: true });
          const data = await body(req);
          if (what === 'log') {
            appendFileSync(join(d, 'events.jsonl'), data);
          } else if (what === 'audio') {
            const sr = Number(url.searchParams.get('sr'));
            const seg = Number(url.searchParams.get('seg')) || 1;
            appendWav(join(d, `audio-${seg}.wav`), sr, data);
          } else throw new Error('bad request');
          res.statusCode = 204;
          res.end();
        } catch (e) {
          res.statusCode = 400;
          res.end(String(e));
        }
      });
    },
  };
}
