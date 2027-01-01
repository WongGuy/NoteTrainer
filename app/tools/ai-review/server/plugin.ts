// The review's dev server: the review page at /, the app being previewed at
// /app (with every ai() text tagged), and the decisions on texts and chord shapes
// under /__review.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { normalizePath, type Plugin, type ViteDevServer } from 'vite';
import type { ApplyResult, Concern, Decisions, ShapeApplyResult, ShapeDecisions, ShapeState, State } from '../types';
import { applyAll } from './apply';
import { scan, scanCode } from './scan';
import { applyShapes, scanShapes, SHAPES_FILE } from './shapes';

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

/** ai( → __ai("<id>")( for a string, or __ai("<id>")`...` for a template, so its values can be told apart. Plain texts with a concern get the same. */
export function tagCalls(file: string, code: string, concerns: Concern[] = []): string {
  const edits = scanCode(file, code, concerns).flatMap(({ item, kind, start, end, arg }) => {
    const make = `__ai("${item.id}")`;
    if (kind === 'markup' || kind === 'attribute') return [{ start, end, code: `{${make}(${JSON.stringify(item.text)})}` }];
    if (arg.type === 'TemplateLiteral')
      return [
        { start, end: arg.start, code: make },
        { start: arg.end, end, code: '' },
      ];
    return kind === 'call'
      ? [{ start, end: start + 'ai'.length, code: make }]
      : [
          { start, end: start, code: `${make}(` },
          { start: end, end, code: ')' },
        ];
  });
  let out = code;
  for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.code + out.slice(e.end);
  return out;
}

export function reviewPlugin(root: string): Plugin {
  const here = join(root, 'tools/ai-review');
  const saved = join(here, 'decisions.json');
  const savedShapes = join(here, 'shape-decisions.json');
  const flagged = join(here, 'concerns.json');
  const base = `${normalizePath(root)}/`;

  const read = <T>(path: string, none: T): T => (existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as T) : none);
  const write = (path: string, data: unknown) => writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);
  /** Null: undecided again. */
  function change<T>(path: string, changes: Record<string, T | null>) {
    const all = read<Record<string, T>>(path, {});
    for (const [id, d] of Object.entries(changes)) {
      if (d) all[id] = d;
      else delete all[id];
    }
    write(path, all);
  }

  const load = () => read<Decisions>(saved, {});
  const concerns = () => read<Concern[]>(flagged, []);

  function state(): State {
    const { found, problems } = scan(root, concerns());
    const items = found.map((f) => f.item);
    const all = load();
    const decisions = Object.fromEntries(items.flatMap((i) => (all[i.id]?.twins === i.twins ? [[i.id, all[i.id]]] : [])));
    return { items, decisions, problems };
  }

  function apply(server: ViteDevServer): ApplyResult {
    const before = state();
    const r = applyAll(root, before.decisions, concerns());
    write(saved, r.decisions);
    if (existsSync(flagged)) write(flagged, r.concerns);
    // Don't wait for the file watcher: the page reloads the preview right away.
    for (const file of new Set(before.items.map((i) => i.file))) server.moduleGraph.onFileChange(base + file);
    const after = state();
    return { ...after, applied: r.applied, problems: [...after.problems, ...r.problems] };
  }

  const shapesPath = join(root, SHAPES_FILE);

  function shapeState(): ShapeState {
    const items = scanShapes(readFileSync(shapesPath, 'utf8'));
    const all = read<ShapeDecisions>(savedShapes, {});
    return { items, decisions: Object.fromEntries(items.flatMap((i) => (all[i.id] ? [[i.id, all[i.id]]] : []))) };
  }

  function applyShapeDecisions(server: ViteDevServer): ShapeApplyResult {
    const r = applyShapes(readFileSync(shapesPath, 'utf8'), shapeState().decisions);
    if (r.applied.length) writeFileSync(shapesPath, r.code);
    write(savedShapes, {});
    server.moduleGraph.onFileChange(base + SHAPES_FILE);
    return { ...shapeState(), applied: r.applied.length };
  }

  const page = (script: string, title: string) =>
    `<!doctype html><html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>${title}</title></head><body><script type="module" src="${script}"></script></body></html>`;
  const src = (path: string) => `/@fs/${base}tools/ai-review/${path}`.replace('/@fs//', '/@fs/');

  // Which texts are tagged depends on the concerns too, which Vite doesn't know.
  let tagged = '';
  function freshTags(server: ViteDevServer) {
    const now = JSON.stringify(concerns());
    if (now !== tagged) server.moduleGraph.invalidateAll();
    tagged = now;
  }

  return {
    name: 'ai-review',
    enforce: 'pre',
    transform(code, id) {
      if (id.includes('?') || !id.startsWith(base)) return null;
      const file = id.slice(base.length);
      if (!/^(web\/src|shared)\//.test(file) || file === 'shared/ai.ts') return null;
      const out = tagCalls(file, code, concerns());
      return out === code ? null : { code: out, map: null };
    },
    configureServer(server) {
      server.middlewares.use('/__review', async (req, res) => {
        try {
          // Other sites open in the browser must not be able to edit the source.
          if (!['same-origin', 'none', undefined].includes(req.headers['sec-fetch-site'] as string | undefined)) return send(res, { error: 'cross-site' }, 403);
          const route = `${req.method} ${req.url}`;
          if (route === 'GET /state') return send(res, state());
          if (route === 'PUT /decisions') {
            change(saved, await body<Record<string, Decisions[string] | null>>(req));
            return send(res, { ok: true });
          }
          if (route === 'POST /apply') return send(res, apply(server));
          if (route === 'GET /shapes') return send(res, shapeState());
          if (route === 'PUT /shapes') {
            change(savedShapes, await body<Record<string, ShapeDecisions[string] | null>>(req));
            return send(res, { ok: true });
          }
          if (route === 'POST /shapes/apply') return send(res, applyShapeDecisions(server));
          send(res, { error: 'not found' }, 404);
        } catch (e) {
          send(res, { error: (e as Error).message }, 500);
        }
      });
      server.middlewares.use(async (req, res, next) => {
        const path = new URL(req.url ?? '/', 'http://x').pathname;
        if (path !== '/' && path !== '/app') return next();
        try {
          if (path === '/app') freshTags(server);
          const html =
            path === '/'
              ? page(src('ui/main.ts'), 'AI review')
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
