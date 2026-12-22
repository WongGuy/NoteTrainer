// Finds every ai() call in the app's source, and the plain texts with a concern.

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseSvelte } from 'svelte/compiler';
import { parseAst } from 'vite';
import { partsOf, showParts, type Concern, type Item, type Part } from '../types';

/** Where AI-written text is marked (see "UI text" in CLAUDE.md), in the order the review goes. */
const FOLDERS = ['web/src/pages', 'web/src/components', 'web/src', 'web/src/lib', 'shared', 'worker'];
const MARKER = 'shared/ai.ts';

export interface AstNode {
  type: string;
  start: number;
  end: number;
  [key: string]: unknown;
}

/** What holds the text: an ai() call, a plain string or template, text in the markup, or a quoted attribute. */
type Kind = 'call' | 'string' | 'markup' | 'attribute';

/** An item plus where it is in the file, for editing it. */
export interface Found {
  item: Item;
  kind: Kind;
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

type Text = Pick<Found, 'kind' | 'start' | 'end' | 'arg' | 'parents'> & { parts: Part[] | null };

const isMarker = (n: AstNode | undefined) =>
  n?.type === 'CallExpression' &&
  (n.callee as AstNode).type === 'Identifier' &&
  (n.callee as AstNode).name === 'ai' &&
  (n.arguments as AstNode[]).length === 1;

/** The text a node holds, if it isn't marked. */
function plainText(node: AstNode, parents: AstNode[], code: string): Text | null {
  const parent = parents.at(-1);
  if (node.type === 'Text') {
    const data = node.data as string;
    const { start, end } = node;
    if (parent?.type === 'Attribute') {
      if ((parent.value as AstNode[]).length !== 1) return null;
      const quoted = /["']/.test(code[start - 1]) ? 1 : 0;
      return { kind: 'attribute', start: start - quoted, end: end + quoted, arg: node, parents, parts: [{ text: data }] };
    }
    if (parent?.type !== 'Fragment' || !data.trim()) return null;
    const raw = code.slice(start, end);
    return {
      kind: 'markup',
      start: start + raw.length - raw.trimStart().length,
      end: start + raw.trimEnd().length,
      arg: node,
      parents,
      parts: [{ text: data.trim().replace(/\s+/g, ' ') }],
    };
  }
  // Not the words of the code itself: import paths, keys and types.
  if (isMarker(parent) || /^(Import|Export|TS)/.test(parent?.type ?? '') || (parent?.type === 'Property' && parent.key === node)) return null;
  const parts = readParts(node, code);
  return parts && { kind: 'string', start: node.start, end: node.end, arg: node, parents, parts };
}

export function scanCode(file: string, code: string, concerns: Concern[] = []): Found[] {
  const here = concerns.filter((c) => c.file === file);
  if (!code.includes('ai(') && !here.length) return [];
  const lines = code.split('\n');
  const lineAt = (pos: number) => code.slice(0, pos).split('\n').length - 1;
  const concernOf = (parts: Part[] | null) => parts && here.find((c) => c.text === showParts(parts));
  const texts: Text[] = [];
  walk(parseFile(file, code), [], (node, parents) => {
    if (isMarker(node)) {
      const arg = (node.arguments as AstNode[])[0];
      texts.push({ kind: 'call', start: node.start, end: node.end, arg, parents, parts: readParts(arg, code) });
    } else if (here.length) {
      const text = plainText(node, parents, code);
      if (text && concernOf(text.parts)) texts.push(text);
    }
  });
  texts.sort((a, b) => a.start - b.start);

  // The id is made of what the text is and the line it is on, not the line
  // number, so edits elsewhere in the file keep it.
  const keys = texts.map(({ start, end }) => [file, code.slice(start, end), lines[lineAt(start)].trim()].join('\0'));
  return texts.map(({ kind, start, end, arg, parents, parts }, i): Found => {
    const line = lineAt(start);
    const from = Math.max(0, line - 3);
    const nth = keys.slice(0, i).filter((k) => k === keys[i]).length;
    const concern = concernOf(parts);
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
        concern: concern ? { problem: concern.problem, suggestion: concern.suggestion } : null,
        context: { from: from + 1, lines: lines.slice(from, line + 4), at: line - from },
      },
      kind,
      start,
      end,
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

export function scan(root: string, concerns: Concern[] = []): { found: Found[]; problems: string[] } {
  const found: Found[] = [];
  const problems: string[] = [];
  for (const file of sourceFiles(root)) {
    try {
      found.push(...scanCode(file, readFileSync(join(root, file), 'utf8'), concerns));
    } catch (e) {
      problems.push(`${file}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  for (const { item } of found) {
    if (item.concern?.suggestion && !partsOf(item.concern.suggestion, item)) problems.push(`concerns.json: unknown value in "${item.concern.suggestion}"`);
  }
  return { found, problems };
}
