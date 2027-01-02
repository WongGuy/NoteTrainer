// Finds the chord shapes marked with aiShape(), and edits them as decided. Each has
// a line of its own in the source, so unlike a text a removed one just goes.

import type { ShapeDecisions, ShapeItem } from '../types';

export const SHAPES_FILE = 'shared/chordShapes.ts';

/** The lists in the source whose shapes don't say which pack they are in. */
const LISTS: Record<string, string> = { TRIADS: 'triad', INVERSIONS: 'inversion', EXTRAS: 'chart' };

const LIST = /^const (\w+):/;
const PACK = /^ {2}(\w+): \[\s*$/;
const TYPE = /^\s*\['([^']+)',.*\[\s*$/;
const MARKED = /^(\s*)aiShape\('([^']+)'\)(,?)/;

/** Every marked shape, under the id it has in the app. */
export function scanShapes(code: string): ShapeItem[] {
  const items: ShapeItem[] = [];
  let pack = '';
  let type = '';
  code.split('\n').forEach((text, i) => {
    const list = LIST.exec(text)?.[1] ?? '';
    pack = LISTS[list] ?? PACK.exec(text)?.[1] ?? pack;
    type = TYPE.exec(text)?.[1] ?? type;
    const shape = MARKED.exec(text)?.[2];
    if (!shape) return;
    const frets = shape.split(' | ')[0].trim();
    items.push({ id: `${pack} ${type} ${frets.replaceAll(' ', '-')}`, frets, line: i + 1 });
  });
  const marked = code.match(/\baiShape\(/g)?.length ?? 0;
  if (items.length !== marked) throw new Error(`${SHAPES_FILE}: ${marked} shapes marked, ${items.length} understood`);
  return items;
}

/** The source with accepted shapes unmarked, removed ones gone, and the `aiShape` import dropped once unused. */
export function applyShapes(code: string, decisions: ShapeDecisions): { code: string; applied: string[] } {
  const items = scanShapes(code);
  const decided = new Map(items.flatMap((i) => (decisions[i.id] ? [[i.line, decisions[i.id]] as const] : [])));
  const lines = code.split('\n').flatMap((text, i) => {
    const action = decided.get(i + 1);
    if (!action) return [text];
    return action === 'remove' ? [] : [text.replace(MARKED, "$1'$2'$3")];
  });
  let out = lines.join('\n');
  // A chord left without shapes goes too.
  if (decided.size) out = out.replace(/^ *\['[^']+',[^\n]*\[\r?\n *\]\],\r?\n/gm, '');
  if (!scanShapes(out).length) out = out.replace(/^import \{ aiShape \} from '[^']*';\r?\n/m, '');
  return { code: out, applied: items.filter((i) => decisions[i.id]).map((i) => i.id) };
}
