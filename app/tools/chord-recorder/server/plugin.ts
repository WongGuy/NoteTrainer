// The recorder's dev server: its page at /, and under /__chords the recordings, each in
// app/chord-recordings/<id>/ as audio.wav (the raw input, 32-bit float, mono) and session.json.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { normalizePath, type Plugin } from 'vite';
import { appendWav, body } from '../../../scripts/capture-plugin.mjs';
import type { Session } from '../types';

export function recorderPlugin(root: string): Plugin {
  const folder = join(root, 'chord-recordings');

  /** Takes so far of each shape, over all sessions. */
  function recorded(): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const id of existsSync(folder) ? readdirSync(folder) : []) {
      const file = join(folder, id, 'session.json');
      if (!existsSync(file)) continue;
      for (const t of (JSON.parse(readFileSync(file, 'utf8')) as Session).takes) counts[t.shape] = (counts[t.shape] ?? 0) + 1;
    }
    return counts;
  }

  return {
    name: 'chord-recorder',
    configureServer(server) {
      server.middlewares.use('/__chords', async (req, res) => {
        try {
          // Other sites open in the browser must not be able to write here.
          if (!['same-origin', 'none', undefined].includes(req.headers['sec-fetch-site'] as string | undefined)) throw new Error('cross-site');
          const url = new URL(req.url ?? '/', 'http://x');
          if (req.method === 'GET' && url.pathname === '/recorded') {
            res.setHeader('Content-Type', 'application/json');
            return res.end(JSON.stringify(recorded()));
          }
          const [, id, what] = url.pathname.split('/');
          if (req.method !== 'POST' || !/^\d{8}-\d{6}$/.test(id)) throw new Error('bad request');
          const dir = join(folder, id);
          const data = await body(req);
          mkdirSync(dir, { recursive: true });
          if (what === 'audio') appendWav(join(dir, 'audio.wav'), Number(url.searchParams.get('sr')), data);
          else if (what === 'session') writeFileSync(join(dir, 'session.json'), data);
          else throw new Error('bad request');
          res.statusCode = 204;
          res.end();
        } catch (e) {
          res.statusCode = 400;
          res.end((e as Error).message);
        }
      });
      server.middlewares.use(async (req, res, next) => {
        if (new URL(req.url ?? '/', 'http://x').pathname !== '/') return next();
        const script = `/@fs/${normalizePath(root)}/tools/chord-recorder/ui/main.ts`.replace('/@fs//', '/@fs/');
        const html = `<!doctype html><html lang="en"><head><meta charset="UTF-8" /><title>Chord recorder</title></head><body><script type="module" src="${script}"></script></body></html>`;
        try {
          res.setHeader('Content-Type', 'text/html');
          res.end(await server.transformIndexHtml('/', html));
        } catch (e) {
          next(e);
        }
      });
    },
  };
}
