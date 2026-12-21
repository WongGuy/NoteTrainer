// Finds every ai() call in the app's source.

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseSvelte } from 'svelte/compiler';
import { parseAst } from 'vite';
import { showParts, type Item, type Part } from '../types';

/** Where AI-written text is marked (see "UI text" in CLAUDE.md), in the order the review goes. */
const FOLDERS = ['web/src/pages', 'web/src/components', 'web/src', 'web/src/lib', 'shared', 'worker'];
const MARKER = 'shared/ai.ts';

export interface AstNode {
  type: string;
  start: number;
  end: number;
  [key: string]: unknown;
}

/** An item plus where it is in the file, for editing it. */
export interface Found {
  item: Item;
  start: number;
  end: number;
  arg: AstNode;
  /** The nodes around the call, outermost first. */
  parents: AstNode[];
}

const isNode = (v: unknown): v is AstNode => !!v && typeof v === 'object' && typeof (v as AstNode).type === 'string';

function walk(node: AstNode, parents: AstNode[], visit: (n: AstNode, parents: AstNode[]) => void) {
  visit(node, parents);
  const inside = [...parents, node];
  for (const [key, v] of Object.entries(node)) {
    if (key === 'metadata') continue;
    if (Array.isArray(v)) v.forEach((c) => isNode(c) && walk(c, inside, visit));
    else if (isNode(v)) walk(v, inside, visit);
  }
}

export function parseFile(file: string, code: string): AstNode {
  return (file.endsWith('.svelte')
    ? parseSvelte(code, { modern: true })
    : parseAst(code, { lang: 'ts' })) as unknown as AstNode;
}

/** Wrappers that don't change which value is read: a!, a?.b, (a). */
const WRAPPERS = ['TSNonNullExpression', 'ChainExpression', 'ParenthesizedExpression'];

/** A short name for a value in a template: the last thing it reads, e.g. g.timeouts → timeouts. */
function valueName(node: AstNode, taken: Set<string>): string {
  let name = '';
  walk(node, [], (n, parents) => {
    if (name || n.type !== 'Identifier' || n.name === 'undefined') return;
    const up = [...parents];
    let at = n;
    const climb = () => {
      while (up.length && WRAPPERS.includes(up.at(-1)!.type)) at = up.pop()!;
      return up.at(-1);
    };
    // As the property of a.b, it stands for the whole of a.b.
    let parent = climb();
    if (parent?.type === 'MemberExpression' && !parent.computed && parent.property === at) {
      at = up.pop()!;
      parent = climb();
    }
    if (parent?.type === 'CallExpression' && parent.callee === at) return; // a function's name
    if (parent?.type === 'MemberExpression' && !parent.computed && parent.object === at) {
      // Something is read from it, so that has the better name; unless it is a method.
      up.pop();
      at = parent;
      const call = climb();
      if (!(call?.type === 'CallExpression' && call.callee === at)) return;
    }
    name = n.name as string;
  });
  name ||= 'value';
  let unique = name;
  for (let i = 2; taken.has(unique); i++) unique = `${name}${i}`;
  taken.add(unique);
  return unique;
}

function readParts(arg: AstNode, code: string): Part[] | null {
  if (arg.type === 'Literal' && typeof arg.value === 'string') return [{ text: arg.value }];
  if (arg.type !== 'TemplateLiteral') return null;
  const quasis = arg.quasis as (AstNode & { value: { cooked: string } })[];
  const values = arg.expressions as AstNode[];
  const taken = new Set<string>();
  return quasis.flatMap((q, i): Part[] => [
    ...(q.value.cooked ? [{ text: q.value.cooked }] : []),
    ...(values[i] ? [{ name: valueName(values[i], taken), code: code.slice(values[i].start, values[i].end) }] : []),
  ]);
}

function functionName(parents: AstNode[]): string | null {
  for (let i = parents.length - 1; i >= 0; i--) {
    const p = parents[i];
    if (p.type === 'FunctionDeclaration') return (p.id as AstNode | null)?.name as string;
    if (p.type === 'MethodDefinition') return (p.key as AstNode).name as string;
  }
  return null;
}

export function scanCode(file: string, code: string): Found[] {
  if (!code.includes('ai(')) return [];
  const lines = code.split('\n');
  const lineAt = (pos: number) => code.slice(0, pos).split('\n').length - 1;
  const calls: { node: AstNode; parents: AstNode[] }[] = [];
  walk(parseFile(file, code), [], (node, parents) => {
    if (node.type !== 'CallExpression') return;
    const callee = node.callee as AstNode;
    if (callee.type === 'Identifier' && callee.name === 'ai' && (node.arguments as AstNode[]).length === 1) calls.push({ node, parents });
  });
  calls.sort((a, b) => a.node.start - b.node.start);

  // The id is made of what the text is and the line it is on, not the line
  // number, so edits elsewhere in the file keep it.
  const keys = calls.map(({ node }) => [file, code.slice(node.start, node.end), lines[lineAt(node.start)].trim()].join('\0'));
  return calls.map(({ node, parents }, i): Found => {
    const arg = (node.arguments as AstNode[])[0];
    const line = lineAt(node.start);
    const from = Math.max(0, line - 3);
    const nth = keys.slice(0, i).filter((k) => k === keys[i]).length;
    const parts = readParts(arg, code);
    const attr = parents.filter((p) => p.type === 'Attribute').at(-1);
    return {
      item: {
        id: createHash('sha256').update(`${keys[i]}\0${nth}`).digest('hex').slice(0, 8),
        file,
        line: line + 1,
        text: parts ? showParts(parts) : code.slice(arg.start, arg.end),
        parts,
        attr: (attr?.name as string | undefined) ?? null,
        fn: functionName(parents),
        twins: keys.filter((k) => k === keys[i]).length,
        context: { from: from + 1, lines: lines.slice(from, line + 4), at: line - from },
      },
      start: node.start,
      end: node.end,
      arg,
      parents,
    };
  });
}

/** Every source file that may hold ai() calls, as paths from app/. */
export function sourceFiles(root: string): string[] {
  const rank = (f: string) => {
    const i = FOLDERS.findIndex((d) => f.startsWith(`${d}/`) && !f.slice(d.length + 1).includes('/'));
    return i < 0 ? FOLDERS.findIndex((d) => f.startsWith(`${d}/`) && d !== 'web/src') : i;
  };
  return ['web/src', 'shared', 'worker']
    .flatMap((d) => readdirSync(join(root, d), { recursive: true, encoding: 'utf8' }).map((f) => `${d}/${f.replaceAll('\\', '/')}`))
    .filter((f) => /\.(ts|svelte)$/.test(f) && f !== MARKER)
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

export function scan(root: string): { found: Found[]; problems: string[] } {
  const found: Found[] = [];
  const problems: string[] = [];
  for (const file of sourceFiles(root)) {
    try {
      found.push(...scanCode(file, readFileSync(join(root, file), 'utf8')));
    } catch (e) {
      problems.push(`${file}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  return { found, problems };
}
