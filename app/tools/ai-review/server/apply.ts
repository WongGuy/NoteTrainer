// Turns accepted and rewritten texts into plain, unmarked source. Removals are
// left alone: what goes with the text (its element, its prop) needs judgment.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { partsOf, showParts, type Concern, type Decision, type Decisions, type Part } from '../types';
import { scan, scanCode, type AstNode, type Found } from './scan';

function quote(text: string): string {
  const q = text.includes("'") && !text.includes('"') ? '"' : "'";
  const body = text.replaceAll('\\', '\\\\').replaceAll('\n', '\\n').replaceAll('\r', '\\r').replaceAll(q, `\\${q}`);
  return q + body + q;
}

function literal(parts: Part[]): string {
  if (parts.every((p) => 'text' in p)) return quote(showParts(parts));
  const text = (s: string) => s.replaceAll('\\', '\\\\').replaceAll('`', '\\`').replaceAll('${', '\\${');
  return `\`${parts.map((p) => ('text' in p ? text(p.text) : `\${${p.code}}`)).join('')}\``;
}

/** Where the text can be written straight into the markup: {ai('Save')} → Save, title={ai('Save')} → title="Save". */
function plainMarkup(f: Found, text: string): { start: number; end: number; code: string } | null {
  if (/[{}<>&\n]/.test(text)) return null;
  if (f.kind === 'attribute') return text.includes('"') ? null : { start: f.start, end: f.end, code: `"${text}"` };
  if (f.kind === 'markup') return text && text === text.trim() ? { start: f.start, end: f.end, code: text } : null;
  const tag = f.parents.at(-1);
  if (tag?.type !== 'ExpressionTag') return null;
  const around = f.parents.at(-2);
  if (around?.type === 'Attribute') {
    return around.value === tag && !text.includes('"') ? { start: tag.start, end: tag.end, code: `"${text}"` } : null;
  }
  // Markup drops or merges spaces at the ends of a text, so those stay in quotes.
  return around?.type === 'Fragment' && text && text === text.trim() ? { start: tag.start, end: tag.end, code: text } : null;
}

function edit(f: Found, d: Decision, code: string): { start: number; end: number; code: string } {
  const { item } = f;
  const parts = d.action === 'rewrite' ? partsOf(d.text ?? '', item) : item.parts;
  if (d.action === 'rewrite' && !parts?.length) throw new Error(`${item.file}:${item.line}: rewrite has no text or an unknown value`);
  const plain = parts?.every((p) => 'text' in p) ? plainMarkup(f, showParts(parts)) : null;
  if (plain) return plain;
  const argument = d.action === 'rewrite' ? literal(parts!) : code.slice((f.arg as AstNode).start, (f.arg as AstNode).end);
  return { start: f.start, end: f.end, code: f.kind === 'markup' || f.kind === 'attribute' ? `{${argument}}` : argument };
}

/** The file with its accepted and rewritten texts unmarked, and the `ai` import dropped once unused. */
export function applyToCode(file: string, code: string, decisions: Decisions, concerns: Concern[] = []): { code: string; applied: string[] } {
  const before = scanCode(file, code, concerns);
  const isDecided = (f: Found) => ['accept', 'rewrite'].includes(decisions[f.item.id]?.action);
  // A concern goes once every text it is about is decided, so one kept as it is waits for the others.
  const waits = (f: Found) => f.item.concern && decisions[f.item.id].action === 'accept' && !before.every((g) => g.item.text !== f.item.text || isDecided(g));
  const decided = before.filter((f) => isDecided(f) && !waits(f));
  // Keeping a plain text as it is changes nothing here: only its concern goes.
  const chosen = decided.filter((f) => f.kind === 'call' || decisions[f.item.id].action === 'rewrite');
  const kept = decided.filter((f) => !chosen.includes(f));
  // An ai() inside another ai()'s value would be edited twice: the outer one waits for the next Apply.
  const inner = chosen.filter((f) => !chosen.some((g) => g !== f && g.start > f.start && g.end < f.end));
  let out = code;
  for (const f of [...inner].reverse()) {
    const e = edit(f, decisions[f.item.id], code);
    out = out.slice(0, e.start) + e.code + out.slice(e.end);
  }
  const calls = (found: Found[]) => found.filter((f) => f.kind === 'call').length;
  const left = calls(scanCode(file, out));
  if (left !== calls(before) - calls(inner)) throw new Error(`${file}: the edit did not come out right`);
  if (calls(inner) && !left) out = out.replace(/^[ \t]*import \{ ai \} from '[^']*';\r?\n/m, '');
  return { code: out, applied: [...inner, ...kept].map((f) => f.item.id) };
}

/** Apply every accept and rewrite. Returns the decisions still open, under the ids their texts have now, and the concerns left. */
export function applyAll(
  root: string,
  decisions: Decisions,
  concerns: Concern[] = [],
): { applied: number; decisions: Decisions; concerns: Concern[]; problems: string[] } {
  const { found } = scan(root, concerns);
  const next: Decisions = {};
  const problems: string[] = [];
  let applied = 0;
  let open = concerns;
  for (const file of new Set(found.map((f) => f.item.file))) {
    const before = found.filter((f) => f.item.file === file);
    let done: string[] = [];
    try {
      const path = join(root, file);
      const code = readFileSync(path, 'utf8');
      const r = applyToCode(file, code, decisions, concerns);
      if (r.code !== code) writeFileSync(path, r.code);
      done = r.applied;
      // A concern is over once each text it is about is decided.
      open = open.filter((c) => {
        const about = before.filter((f) => c.file === file && f.item.text === c.text);
        return !about.length || about.some((f) => !done.includes(f.item.id));
      });
    } catch (e) {
      problems.push((e as Error).message);
    }
    applied += done.length;
    // Unmarking one text can change the line another is on, and so its id. The
    // texts left keep their order, so match them up by it.
    const after = done.length ? scanCode(file, readFileSync(join(root, file), 'utf8'), open) : before;
    before
      .filter((f) => !done.includes(f.item.id))
      .forEach((f, i) => {
        const d = decisions[f.item.id];
        if (d) next[after[i].item.id] = { ...d, twins: after[i].item.twins };
      });
  }
  return { applied, decisions: next, concerns: open, problems };
}
