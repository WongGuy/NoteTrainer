// The AI text review tool (tools/ai-review) edits source files, so its scan and
// its edits are tested here.

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CHART_SHAPES, CHORD_PACKS, chordShape, packShapes } from '../shared/chordShapes';
import { applyAll, applyToCode } from '../tools/ai-review/server/apply';
import { tagCalls } from '../tools/ai-review/server/plugin';
import { scan, scanCode } from '../tools/ai-review/server/scan';
import { applyShapes, scanShapes, SHAPES_FILE } from '../tools/ai-review/server/shapes';
import type { Concern, Decision, Decisions } from '../tools/ai-review/types';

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

describe('concerns', () => {
  const about = (file: string, text: string): Concern => ({ file, text, problem: 'Wrong' });
  const plain = page(
    `<p title="Tip">\n  Some\n  words {n}</p><i>{\`\${n} left\`}</i>`,
    "import x from 'Tip';\nconst t = { Hi: 'Hi' };\n",
  );
  const all = ['Hi', 'Tip', 'Some words', '{n} left'].map((t) => about('a.svelte', t));

  it('finds plain texts in scripts, attributes and markup, but not paths and keys', () => {
    expect(scanCode('a.svelte', plain, all).map((f) => [f.item.text, f.kind, f.item.concern?.problem])).toEqual([
      ['Hi', 'string', 'Wrong'],
      ['Tip', 'attribute', 'Wrong'],
      ['Some words', 'markup', 'Wrong'],
      ['{n} left', 'string', 'Wrong'],
    ]);
    expect(scanCode('b.svelte', plain, all)).toEqual([]);
  });

  it('puts one on an ai() text without listing it twice', () => {
    const found = scanCode('a.ts', `${IMPORT}f(ai('Hi'));\n`, [about('a.ts', 'Hi')]);
    expect(found.map((f) => [f.kind, f.item.concern?.problem])).toEqual([['call', 'Wrong']]);
  });

  it('ties plain texts to their ids in the preview', () => {
    const [hi, tip, words, left] = scanCode('a.svelte', plain, all).map((f) => f.item.id);
    const out = tagCalls('a.svelte', plain, all);
    expect(out).toContain(`{ Hi: __ai("${hi}")('Hi') }`);
    expect(out).toContain(`title={__ai("${tip}")("Tip")}`);
    expect(out).toContain(`{__ai("${words}")("Some words")} {n}`);
    expect(out).toContain(`{__ai("${left}")\`\${n} left\`}`);
  });

  it('rewrites each kind in place and leaves a kept text alone', () => {
    const [hi, tip, words, left] = scanCode('a.svelte', plain, all).map((f) => f.item.id);
    const r = applyToCode('a.svelte', plain, { [hi]: accept, [tip]: rewrite('Say "hi"'), [words]: rewrite('Fewer'), [left]: rewrite('Left: {n}') }, all);
    expect(r.applied).toHaveLength(4);
    expect(r.code).toContain("{ Hi: 'Hi' }");
    expect(r.code).toContain(`<p title={'Say "hi"'}>\n  Fewer {n}</p><i>{\`Left: \${n}\`}</i>`);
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

  it('drops a concern once all its texts are decided', () => {
    root = mkdtempSync(join(tmpdir(), 'ai-review-'));
    for (const d of ['web/src', 'shared', 'worker']) mkdirSync(join(root, d), { recursive: true });
    const path = join(root, 'shared/a.ts');
    writeFileSync(path, "f('One');\ng('One');\nh('Two');\n");
    const concerns: Concern[] = ['One', 'Two'].map((text) => ({ file: 'shared/a.ts', text, problem: 'Wrong' }));
    const [one, other, two] = scan(root, concerns).found.map((f) => f.item.id);

    // One of the two is still open, so the kept one waits.
    const first = applyAll(root, { [one]: accept, [two]: accept }, concerns);
    expect(first).toMatchObject({ applied: 1, problems: [], decisions: { [one]: accept } });
    expect(first.concerns.map((c) => c.text)).toEqual(['One']);

    const second = applyAll(root, { ...first.decisions, [other]: rewrite('1') }, first.concerns);
    expect(second).toMatchObject({ applied: 2, decisions: {}, concerns: [] });
    expect(readFileSync(path, 'utf8')).toBe("f('One');\ng('1');\nh('Two');\n");
  });
});

describe('chord shapes', () => {
  it('are the ones the app marks as not reviewed', () => {
    const code = readFileSync(new URL('../shared/chordShapes.ts', import.meta.url), 'utf8');
    const marked = [...CHORD_PACKS.flatMap(packShapes), ...CHART_SHAPES].filter((s) => s.unreviewed);
    expect(marked.map((s) => s.id).sort()).toEqual(scanShapes(code).map((s) => s.id).sort());
  });

  const SHAPES = `import { aiShape } from './ai';
import { mod12 } from './theory';

const TRIADS: [type: string, quality: string, shapes: string[]][] = [
  ['maj', '', [
    aiShape('x 3 5 5 5 x | 1 5 1 3'),
    aiShape('8 7 5 x x x | 1 3 5'),
  ]],
  ['sus2', 'sus2', [
    aiShape('x 3 5 5 3 x | 1 5 1 2'),
  ]],
];

const INVERSIONS: [type: string, shapes: string[]][] = [
  ['7', [
    aiShape('x 7 8 5 8 x | 3 b7 1 5'),
  ]],
];
`;
  const ids = ['triad maj x-3-5-5-5-x', 'triad maj 8-7-5-x-x-x', 'triad sus2 x-3-5-5-3-x', 'inversion 7 x-7-8-5-8-x'];

  it('finds every marked one in the app, under its id', () => {
    const items = scanShapes(readFileSync(join(import.meta.dirname, '..', SHAPES_FILE), 'utf8'));
    expect(items.filter((i) => !chordShape(i.id))).toEqual([]);
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
  });

  it('says so when it cannot read one', () => {
    expect(() => scanShapes(`${SHAPES}const x = aiShape(y);\n`)).toThrow('5 shapes marked, 4 understood');
  });

  it('unmarks accepted ones and takes removed ones out, in either line ending', () => {
    for (const eol of ['\n', '\r\n']) {
      const code = SHAPES.replaceAll('\n', eol);
      expect(scanShapes(code).map((i) => i.id)).toEqual(ids);
      const r = applyShapes(code, { [ids[0]]: 'accept', [ids[1]]: 'remove' });
      expect(r.applied).toEqual(ids.slice(0, 2));
      expect(r.code).toBe(
        SHAPES.replace("aiShape('x 3 5 5 5 x | 1 5 1 3')", "'x 3 5 5 5 x | 1 5 1 3'").replace("    aiShape('8 7 5 x x x | 1 3 5'),\n", '').replaceAll('\n', eol),
      );
    }
  });

  it('drops a chord with no shapes left, and the unused import', () => {
    const { code } = applyShapes(SHAPES, { [ids[0]]: 'accept', [ids[1]]: 'accept', [ids[2]]: 'remove', [ids[3]]: 'accept' });
    expect(code).not.toMatch(/aiShape|sus2/);
    expect(code).toContain("import { mod12 } from './theory';");
    expect(code).toContain("    'x 7 8 5 8 x | 3 b7 1 5',");
  });
});
