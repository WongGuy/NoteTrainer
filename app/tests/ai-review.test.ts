// The AI text review tool (tools/ai-review) edits source files, so its scan and
// its edits are tested here.

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { applyAll, applyToCode } from '../tools/ai-review/server/apply';
import { tagCalls } from '../tools/ai-review/server/plugin';
import { scan, scanCode } from '../tools/ai-review/server/scan';
import type { Decision, Decisions } from '../tools/ai-review/types';

const IMPORT = "import { ai } from '../shared/ai';\n";
const page = (markup: string, script = '') => `<script lang="ts">\n${IMPORT}${script}</script>\n\n${markup}\n`;
const accept: Decision = { action: 'accept', twins: 1 };
const rewrite = (text: string): Decision => ({ action: 'rewrite', text, twins: 1 });

/** Decide the nth text of a file and apply. */
function applied(file: string, code: string, ...decisions: (Decision | null)[]): string {
  const ids = scanCode(file, code).map((f) => f.item.id);
  return applyToCode(file, code, Object.fromEntries(decisions.flatMap((d, i) => (d ? [[ids[i], d]] : [])))).code;
}

describe('scan', () => {
  it('finds texts in markup, attributes and scripts, with values as names', () => {
    const code = page(`<p title={ai('Tip')}>{ai(\`Port \${port} busy\`)}</p>`, "const x = ai('Hi');\n");
    expect(scanCode('a.svelte', code).map((f) => [f.item.text, f.item.attr])).toEqual([
      ['Hi', null],
      ['Tip', 'title'],
      ['Port {port} busy', null],
    ]);
  });

  it('skips comments and strings', () => {
    expect(scanCode('a.ts', `${IMPORT}// ai('no')\nconst s = "ai('no')";\n`)).toEqual([]);
  });

  it('gives identical lines their own ids, which stay when other lines move', () => {
    const code = `${IMPORT}f(ai('Input'));\nf(ai('Input'));\n`;
    const ids = scanCode('a.ts', code).map((f) => f.item.id);
    expect(new Set(ids).size).toBe(2);
    expect(scanCode('a.ts', `// new\n${code}`).map((f) => f.item.id)).toEqual(ids);
  });

  it('reads every marked text in the app', () => {
    const { found, problems } = scan(join(import.meta.dirname, '..'));
    expect(problems).toEqual([]);
    expect(new Set(found.map((f) => f.item.id)).size).toBe(found.length);
  });
});

describe('preview', () => {
  it('ties every call to its id', () => {
    const code = `${IMPORT}const a = ai('One'), b = ai(\`Two \${n}\`);\n`;
    const out = tagCalls('a.ts', code);
    for (const f of scanCode('a.ts', code)) expect(out).toContain(`__ai("${f.item.id}")`);
    expect(out).not.toMatch(/\bai\(['`]/);
  });
});

describe('apply', () => {
  it('writes markup and attributes as plain text and drops the unused import', () => {
    expect(applied('a.svelte', page(`<p title={ai('Tip')}>{ai('Save')}</p>`), accept, rewrite('Keep'))).toBe(
      '<script lang="ts">\n</script>\n\n<p title="Tip">Keep</p>\n',
    );
  });

  it('keeps the import while a text is still marked', () => {
    const out = applied('a.svelte', page(`<p>{ai('One')}</p><p>{ai('Two')}</p>`), accept);
    expect(out).toBe(page(`<p>One</p><p>{ai('Two')}</p>`));
  });

  it('keeps values, which a rewrite can move or drop', () => {
    const code = `${IMPORT}f(ai(\`\${n} of \${list.length}\`));\n`;
    const [{ item }] = scanCode('a.ts', code);
    const [a, b] = item.parts!.flatMap((p) => ('name' in p ? [p.name] : []));
    expect(applied('a.ts', code, accept)).toBe('f(`${n} of ${list.length}`);\n');
    expect(applied('a.ts', code, rewrite(`{${b}}: {${a}}`))).toBe('f(`${list.length}: ${n}`);\n');
    expect(applied('a.ts', code, rewrite('All'))).toBe("f('All');\n");
    expect(() => applied('a.ts', code, rewrite('{nope}'))).toThrow('unknown value');
  });

  it('escapes what would break the source', () => {
    const code = `${IMPORT}f(ai('x'));\n`;
    const value = (text: string) => new Function('f', applied('a.ts', code, rewrite(text)));
    for (const text of ["Can't", `"It's"`, 'a\\b', 'one\ntwo', '`tick` ${x}'.replace('{x}', 'x')]) {
      let got = '';
      value(text)((s: string) => (got = s));
      expect(got).toBe(text);
    }
  });

  it('quotes markup text that would change as plain markup', () => {
    for (const text of [' spaced', 'a < b', 'A & B'])
      expect(applied('a.svelte', page(`<p>{ai('x')}</p>`), rewrite(text))).toContain(`<p>{'${text}'}</p>`);
  });

  it('leaves removals alone', () => {
    const code = page(`<p>{ai('One')}</p>`);
    expect(applied('a.svelte', code, { action: 'remove', twins: 1 })).toBe(code);
  });
});

describe('applyAll', () => {
  let root = '';
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('keeps the open decisions on their texts when a line changes', () => {
    root = mkdtempSync(join(tmpdir(), 'ai-review-'));
    for (const d of ['web/src', 'shared', 'worker']) mkdirSync(join(root, d), { recursive: true });
    const path = join(root, 'web/src/a.svelte');
    writeFileSync(path, page(`<p title={ai('Tip')}>{ai('Save')}</p>`));
    const [tip, save] = scan(root).found.map((f) => f.item.id);
    const decisions: Decisions = { [tip]: accept, [save]: { action: 'remove', twins: 1 } };

    const result = applyAll(root, decisions);
    expect(result).toMatchObject({ applied: 1, problems: [] });
    expect(readFileSync(path, 'utf8')).toContain(`<p title="Tip">{ai('Save')}</p>`);
    const [left] = scan(root).found;
    expect(result.decisions).toEqual({ [left.item.id]: { action: 'remove', twins: 1 } });
  });
});
