// The review's dev server: the review page at /, the app being previewed at
// /app (with every ai() text tagged), and the decisions under /__review.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { normalizePath, type Plugin, type ViteDevServer } from 'vite';
import type { ApplyResult, Decisions, State } from '../types';
import { applyAll } from './apply';
import { scan, scanCode } from './scan';

async function body<T>(req: IncomingMessage): Promise<T> {
  const parts: Buffer[] = [];
  for await (const c of req) parts.push(c as Buffer);
  return JSON.parse(Buffer.concat(parts).toString('utf8')) as T;
}

function send(res: ServerResponse, data: unknown, status = 200) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

/** ai( → __ai("<id>")( for a string, or __ai("<id>")`...` for a template, so its values can be told apart. */
export function tagCalls(file: string, code: string): string {
  const edits = scanCode(file, code).flatMap(({ item, start, end, arg }) =>
    arg.type === 'TemplateLiteral'
      ? [
          { start, end: arg.start, code: `__ai("${item.id}")` },
          { start: arg.end, end, code: '' },
        ]
      : [{ start, end: start + 'ai'.length, code: `__ai("${item.id}")` }],
  );
  let out = code;
  for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.code + out.slice(e.end);
  return out;
}

export function reviewPlugin(root: string): Plugin {
  const here = join(root, 'tools/ai-review');
  const saved = join(here, 'decisions.json');
  const base = `${normalizePath(root)}/`;

  const load = (): Decisions => (existsSync(saved) ? (JSON.parse(readFileSync(saved, 'utf8')) as Decisions) : {});
  const save = (d: Decisions) => writeFileSync(saved, `${JSON.stringify(d, null, 2)}\n`);

  function state(): State {
    const { found, problems } = scan(root);
    const items = found.map((f) => f.item);
    const all = load();
    const decisions = Object.fromEntries(items.flatMap((i) => (all[i.id]?.twins === i.twins ? [[i.id, all[i.id]]] : [])));
    return { items, decisions, problems };
  }

  function apply(server: ViteDevServer): ApplyResult {
    const before = state();
    const r = applyAll(root, before.decisions);
    save(r.decisions);
    // Don't wait for the file watcher: the page reloads the preview right away.
    for (const file of new Set(before.items.map((i) => i.file))) server.moduleGraph.onFileChange(base + file);
    const after = state();
    return { ...after, applied: r.applied, problems: [...after.problems, ...r.problems] };
  }

  const page = (script: string, title: string) =>
    `<!doctype html><html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>${title}</title></head><body><script type="module" src="${script}"></script></body></html>`;
  const src = (path: string) => `/@fs/${base}tools/ai-review/${path}`.replace('/@fs//', '/@fs/');

  return {
    name: 'ai-review',
    enforce: 'pre',
    transform(code, id) {
      if (id.includes('?') || !id.startsWith(base)) return null;
      const file = id.slice(base.length);
      if (!/^(web\/src|shared)\//.test(file) || file === 'shared/ai.ts' || !code.includes('ai(')) return null;
      return { code: tagCalls(file, code), map: null };
    },
    configureServer(server) {
      server.middlewares.use('/__review', async (req, res) => {
        try {
          // Other sites open in the browser must not be able to edit the source.
          if (!['same-origin', 'none', undefined].includes(req.headers['sec-fetch-site'] as string | undefined)) return send(res, { error: 'cross-site' }, 403);
          const route = `${req.method} ${req.url}`;
          if (route === 'GET /state') return send(res, state());
          if (route === 'PUT /decisions') {
            const all = load();
            for (const [id, d] of Object.entries(await body<Record<string, Decisions[string] | null>>(req))) {
              if (d) all[id] = d;
              else delete all[id];
            }
            save(all);
            return send(res, { ok: true });
          }
          if (route === 'POST /apply') return send(res, apply(server));
          send(res, { error: 'not found' }, 404);
        } catch (e) {
          send(res, { error: (e as Error).message }, 500);
        }
      });
      server.middlewares.use(async (req, res, next) => {
        const path = new URL(req.url ?? '/', 'http://x').pathname;
        if (path !== '/' && path !== '/app') return next();
        try {
          const html =
            path === '/'
              ? page(src('ui/main.ts'), 'AI text review')
              : readFileSync(join(root, 'web/index.html'), 'utf8').replace(
                  '<script type="module" src="/src/main.ts">',
                  () =>
                    `<script>window.__reviewItems=${JSON.stringify(state().items.map(({ id, parts }) => ({ id, parts }))).replaceAll('<', '\\u003c')}</script><script type="module" src="${src('preview/runtime.ts')}"></script><script type="module" src="${src('preview/main.ts')}"></script><script type="module" src="/src/main.ts">`,
                );
          res.setHeader('Content-Type', 'text/html');
          res.setHeader('Cache-Control', 'no-store');
          res.end(await server.transformIndexHtml(path === '/' ? '/' : '/app', html));
        } catch (e) {
          next(e);
        }
      });
    },
  };
}
