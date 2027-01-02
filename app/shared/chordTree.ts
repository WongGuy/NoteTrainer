// The chord tree: every chord the Chords drill teaches, each grown from a simpler one,
// and every shape from the nearest shape of a chord before it. Its columns are the
// lessons of Jody Fisher's Complete Jazz Guitar Method, in order: triads, larger
// chords, 6ths, 7ths, 9ths and the other chords (Beginning), then altered chords and
// combined alterations (Intermediate). Chords its contents don't name stand beside
// their closest relative.

import { ai } from './ai';
import { CHART_SHAPES, CHORD_PACKS, packShapes, type ChordShape } from './chordShapes';

export const LESSONS: readonly string[] = [
  ai('Triads'), ai('Larger'), ai('6ths'), ai('7ths'), ai('9ths'), ai('Other'), ai('Altered'), ai('Combined'),
];

interface ChordRow {
  id: string;
  /** Missing: its id. */
  label?: string;
  tones: string;
  /** The chord its line comes from. */
  parent?: string;
  /** Column and row on the map. */
  lesson: number;
  row: number;
  /** The row its line runs along, where a chord is between the two. */
  lane?: number;
  /** Chords its shapes can grow from, the likeliest first. All come before it. */
  from: string[];
}

const row = (lesson: number, at: number, id: string, tones: string, from: string, parent?: string, more: { label?: string; lane?: number } = {}): ChordRow => ({
  id, tones, lesson, row: at, from: from ? from.split(' ') : [], parent, ...more,
});

/** In the order they are taught. */
const ROWS: readonly ChordRow[] = [
  row(0, 1, 'major', '1 3 5', '', undefined, { label: 'maj triad' }),
  row(0, 4, 'minor', '1 b3 5', 'major', 'major', { label: 'm triad' }),
  row(0, 5, 'diminished', '1 b3 b5', 'minor', 'minor', { label: 'dim triad' }),
  row(0, 6, 'augmented', '1 3 #5', 'major', 'major', { label: 'aug triad' }),

  row(1, 1, 'maj', '1 3 5', 'major', 'major'),
  row(1, 4, 'm', '1 b3 5', 'minor maj', 'minor'),
  row(1, 5, 'dim', '1 b3 b5', 'diminished m', 'diminished'),
  row(1, 6, 'aug', '1 3 #5', 'augmented maj', 'augmented'),
  row(1, 0, '5', '1 5', 'major', 'major'),
  row(1, 2, 'sus2', '1 2 5', 'maj 5', 'major'),
  row(1, 3, 'sus4', '1 4 5', 'major maj 5', 'major'),

  row(2, 1, '6', '1 3 5 6', 'maj major', 'maj'),
  row(2, 4, 'm6', '1 b3 5 6', '6 m minor', 'm'),
  row(2, 5, 'mb6', '1 b3 5 b6', 'm m6', 'm6'),

  row(3, 1, 'maj7', '1 3 5 7', '6 maj major', '6'),
  row(3, 4, 'm7', '1 b3 5 b7', 'm6 maj7 m minor', 'm6'),
  row(3, 7, '7', '1 3 5 b7', 'm7 maj7 6 maj major', 'm7'),
  row(3, 2, 'mMaj7', '1 b3 5 7', 'm7 maj7 m6 m minor', 'm7'),

  row(4, 1, 'maj9', '1 3 5 7 9', 'maj7', 'maj7'),
  row(4, 4, 'm9', '1 b3 5 b7 9', 'm7', 'm7'),
  row(4, 7, '9', '1 3 5 b7 9', '7 m9 maj9', '7'),
  row(4, 2, 'mMaj9', '1 b3 5 7 9', 'mMaj7 maj9 m9', 'mMaj7'),
  row(4, 0, '6/9', '1 3 5 6 9', '6 maj9', 'maj9'),
  row(4, 3, 'm6/9', '1 b3 5 6 9', 'm6 6/9 m9', 'm9'),

  row(5, 4, 'm11', '1 b3 5 b7 9 11', 'm9 m7', 'm9'),
  row(5, 1, 'maj13', '1 3 5 7 9 13', 'maj9 maj7 6 6/9', 'maj9'),
  row(5, 7, '13', '1 3 5 b7 9 13', '9 7 6', '9'),
  row(5, 0, 'add9', '1 3 5 9', 'maj major maj9', 'maj9'),
  row(5, 5, 'm7b5', '1 b3 b5 b7', 'm7 m6 diminished dim', 'm7', { lane: 5 }),
  row(5, 6, '°7', '1 b3 b5 bb7', 'm7b5 m6 m7 diminished dim', 'm7b5'),
  row(5, 8, '7sus4', '1 4 5 b7', '7 sus4', '7', { lane: 7.5 }),
  row(5, 9, '9sus4', '1 4 5 b7 9', '7sus4 9', '7sus4'),
  row(5, 10, '13sus4', '1 4 5 b7 9 13', '9sus4 13', '9sus4'),

  row(6, 2, '7b5', '1 3 b5 b7', '7', '7', { lane: 7.5 }),
  row(6, 4, '7#5', '1 3 #5 b7', '7 aug', '7', { lane: 7.5 }),
  row(6, 6, '7b9', '1 3 5 b7 b9', '7 9', '7', { lane: 7.5 }),
  row(6, 7, '7#9', '1 3 5 b7 #9', '7 9', '7', { lane: 7.5 }),
  row(6, 8, '7#11', '1 3 5 b7 #11', '7 9 13', '7', { lane: 7.5 }),
  row(6, 9, '7b13', '1 3 5 b7 b13', '7 13', '7', { lane: 7.5 }),
  row(6, 0, 'maj7#5', '1 3 #5 7', 'maj7 augmented aug', 'maj7', { lane: 1.5 }),
  row(6, 1, 'maj7#11', '1 3 5 7 #11', 'maj7 maj9 6/9 maj13', 'maj7', { lane: 1.5 }),

  row(7, 1, '7b5b9', '1 3 b5 b7 b9', '7b5 7b9 7#11', '7b5'),
  row(7, 2, '7b5#9', '1 3 b5 b7 #9', '7b5 7#9 7#11', '7b5'),
  row(7, 3, '7#5b9', '1 3 #5 b7 b9', '7#5 7b9', '7#5'),
  row(7, 4, '7#5#9', '1 3 #5 b7 #9', '7#5 7#9', '7#5'),
  row(7, 5, '9#5', '1 3 #5 b7 9', '7#5 9', '7#5'),
  row(7, 6, '13b9', '1 3 5 b7 b9 13', '7b9 13', '7b9'),
  row(7, 7, '7b9sus4', '1 4 5 b7 b9', '7b9 9sus4 13sus4', '7b9'),
];

export interface TreeNote {
  string: number;
  /** Frets from the root's. */
  at: number;
  label: string;
}

export interface TreeShape {
  /** The shape played and saved. Another chord of the tree can have it too, under its own intervals (7#5 and 7b13). */
  shape: ChordShape;
  chord: TreeChord;
  notes: TreeNote[];
  /** Its own name, where the chord's doesn't say it all: "maj13#11". */
  name?: string;
  /** The shape it grows from. */
  parent?: TreeShape;
  change: ShapeChange;
}

/** What a shape changes of the one it grows from, in frets from its own root. */
export interface ShapeChange {
  /** Notes that are new or moved, by string, with the fret and interval moved from. */
  moved: Map<number, { at: number; label: string } | null>;
  /** Notes left out. */
  gone: TreeNote[];
  /** How many notes differ. */
  notes: number;
}

export interface TreeChord extends Omit<ChordRow, 'parent' | 'from' | 'label'> {
  label: string;
  parent?: TreeChord;
  shapes: TreeShape[];
}

/** C on each string, to compare shapes whose roots are on different ones. */
const C_FRET = [0, 8, 1, 5, 10, 3, 8];

const pure = new Set(['major', 'minor', 'diminished', 'augmented']);
const TRIAD: Record<string, string> = { major: 'maj', minor: 'm', diminished: 'dim', augmented: 'aug', maj: 'maj', m: 'm', dim: 'dim', aug: 'aug', '5': '5', sus2: 'sus2', sus4: 'sus4' };
/** Of the larger major and minor shapes, the ones worth learning: the rest only count in a chart. */
const LARGER: Record<string, string[]> = {
  maj: ['8-10-10-9-8-8', 'x-3-5-5-5-x', 'x-15-14-12-13-x', 'x-x-10-12-13-12', 'x-x-10-9-8-8'],
  m: ['8-10-10-8-8-8', 'x-3-5-5-4-x', 'x-15-13-12-13-x', 'x-x-10-12-13-11', 'x-x-10-8-8-8'],
};
/** The same frets under the name a chart uses more: without a 5th, a b13 is a #5 and a #11 a b5. */
const ALSO: Record<string, { of: string; label: string; as: string }> = {
  '7#5': { of: '7b13', label: 'b13', as: '#5' },
  '7b5': { of: '7#11', label: '#11', as: 'b5' },
};

const BOOK = CHORD_PACKS.flatMap(packShapes);
const fretsOf = (s: ChordShape) => s.id.slice(s.id.lastIndexOf(' ') + 1);
/** Of a triad on three strings: 0 is root position. */
export const inversion = (s: ChordShape): number => ['1', '3', '5'].indexOf(s.notes[0].label.replace(/[b#]/, ''));

function shapesOf(id: string): { shape: ChordShape; notes: TreeNote[]; name?: string }[] {
  const plain = (shape: ChordShape) => ({ shape, notes: shape.notes.map(({ string, at, label }) => ({ string, at, label })) });
  if (TRIAD[id]) {
    const all = CHART_SHAPES.filter((s) => s.pack === 'triad' && s.type === TRIAD[id]);
    if (pure.has(id)) return all.filter((s) => s.notes.length === 3).sort((a, b) => inversion(a) - inversion(b) || b.notes[0].string - a.notes[0].string).map(plain);
    if (LARGER[id]) return LARGER[id].map((f) => plain(all.find((s) => fretsOf(s) === f)!));
    return all.filter((s) => s.notes.length > 3 || !['dim', 'aug'].includes(id)).map(plain);
  }
  const named = [...BOOK, ...CHART_SHAPES.filter((s) => s.pack === 'chart')].filter((s) => s.type === id);
  const own = named.map((s) => {
    const name = s.quality + (s.bass ? `/${s.bass}` : '');
    return { ...plain(s), ...(name !== id && { name }) };
  });
  const also = ALSO[id];
  if (!also) return own;
  const shared = BOOK.filter((s) => s.type === also.of && s.notes.some((n) => n.label === also.label) && !s.notes.some((n) => ['5', '9', '13'].includes(n.label)));
  return [
    ...own,
    ...shared.map((shape) => ({
      shape,
      notes: plain(shape).notes.map((n) => ({ ...n, label: n.label === also.label ? also.as : n.label })),
      ...(shape.bass && { name: `${id}/${shape.bass}` }),
    })),
  ];
}

interface Step extends ShapeChange {
  /** How far apart the two are: the fewer notes and frets, the less. */
  far: number;
  frets: number;
}

/** From one shape to another, on the same root. */
function step(from: TreeShape, to: TreeShape): Step {
  let best: Step | undefined;
  const base = C_FRET[to.shape.rootString];
  const has = new Map(to.notes.map((n) => [n.string, n]));
  const had = new Set(from.notes.map((n) => n.string));
  for (const octave of [-12, 0, 12]) {
    const moved: ShapeChange['moved'] = new Map();
    const gone: TreeNote[] = [];
    let frets = 0;
    for (const n of from.notes) {
      const at = n.at + C_FRET[from.shape.rootString] + octave - base;
      const now = has.get(n.string);
      if (!now) gone.push({ ...n, at });
      else if (now.at !== at) {
        moved.set(n.string, { at, label: n.label });
        frets += Math.abs(now.at - at);
      }
    }
    for (const n of to.notes) if (!had.has(n.string)) moved.set(n.string, null);
    const far = moved.size + gone.length / 2 + frets / 5;
    if (!best || far < best.far) best = { moved, gone, notes: moved.size + gone.length, far, frets };
  }
  return best!;
}

const PACK_RANK: Record<ChordShape['pack'], number> = { triad: 0, inversion: 0, chart: 0, shell: 1, basic: 2, extension: 3, altered: 4 };
/** Simpler shapes of a chord come before its fuller ones. */
const size = (s: TreeShape) => PACK_RANK[s.shape.pack] * 100 + s.notes.length * 10 + (s.name ? 5 : 0);

function grow(s: TreeShape, from: string[], chords: Map<string, TreeChord>) {
  if (s.chord.id === 'major') {
    // Each inversion from the one below it, on the same strings.
    s.parent = s.chord.shapes.find((p) => inversion(p.shape) === inversion(s.shape) - 1 && p.notes.every((n, i) => n.string === s.notes[i].string));
    return;
  }
  const found = [
    ...from.flatMap((id, i) => chords.get(id)!.shapes.map((p) => ({ p, rank: i }))),
    ...(pure.has(s.chord.id) ? [] : s.chord.shapes.filter((p) => size(p) < size(s)).map((p) => ({ p, rank: 0 }))),
  ]
    .filter(({ p }) => p.shape.id !== s.shape.id)
    .map(({ p, rank }) => {
      const change = step(p, s);
      const cost = change.far + 0.4 * change.notes + (p.shape.rootString === s.shape.rootString ? 0 : 0.15) + 0.05 * rank + (p.chord.id === '5' ? 0.5 : 0);
      return { p, change, cost };
    })
    .sort((a, b) => a.cost - b.cost);
  s.parent = found[0].p;
  s.change = found[0].change;
}

function build(): TreeChord[] {
  const chords = new Map<string, TreeChord>();
  for (const { from, parent, label, ...rest } of ROWS) {
    const chord: TreeChord = { ...rest, label: label ?? rest.id, ...(parent && { parent: chords.get(parent)! }), shapes: [] };
    chord.shapes = shapesOf(chord.id).map((s) => ({ ...s, chord, change: { moved: new Map(), gone: [], notes: 0 } }));
    chords.set(chord.id, chord);
    for (const s of chord.shapes) grow(s, from, chords);
  }
  return [...chords.values()];
}

/** Every chord, in the order they are taught. */
export const TREE: readonly TreeChord[] = build();

/** Every shape once, in that order. */
export const TREE_SHAPES: readonly ChordShape[] = [...new Map(TREE.flatMap((c) => c.shapes).map((s) => [s.shape.id, s.shape])).values()];

const CHORD_OF = new Map([...TREE].reverse().flatMap((c) => c.shapes.map((s) => [s.shape.id, c] as const)));
for (const c of TREE) for (const s of c.shapes) if (s.shape.type === c.id) CHORD_OF.set(s.shape.id, c);
/** The chord a shape is of, by the name it goes by itself. */
export const treeChord = (shapeId: string): TreeChord | undefined => CHORD_OF.get(shapeId);

interface Grouping {
  /** In the order they are listed. */
  names: readonly string[];
  /** Which of them a shape is in. */
  of: (s: TreeShape) => number;
}
const INVERSIONS: Grouping = { names: ['Root Position', 'First Inversion', 'Second Inversion'], of: (s) => inversion(s.shape) };
/** The chords whose shapes are listed in groups. To group another's, add it here. */
const GROUPS: Record<string, Grouping> = { major: INVERSIONS, minor: INVERSIONS, diminished: INVERSIONS, augmented: INVERSIONS };

/** A chord's shapes as they are listed: in its groups, or all in one without a name. */
export function shapeGroups({ id, shapes }: TreeChord): { name?: string; shapes: TreeShape[] }[] {
  const by = GROUPS[id];
  return by ? by.names.map((name, i) => ({ name, shapes: shapes.filter((s) => by.of(s) === i) })) : [{ shapes }];
}

/**
 * Every shape once, in the order the mix brings new ones in: the chords as the
 * lessons go, two shapes at a time, with more of the earlier ones in between. So every chord is met before every shape of any but the simplest.
 */
export const MIX_SHAPES: readonly ChordShape[] = (() => {
  const all = TREE.flatMap((c, at) =>
    c.shapes.map(({ shape }, i) => ({ shape, at, turn: i % 2, round: c.lesson / 2 + 2 * Math.floor(i / 2) })),
  ).sort((a, b) => a.round - b.round || a.turn - b.turn || a.at - b.at);
  return [...new Set(all.map((s) => s.shape))];
})();

const degree = (l: string) => l.replace(/\D/g, '');
const sameDegree = (a: string, b: string) => degree(a) === degree(b) || (degree(a) === '3' && '24'.includes(degree(b))) || (degree(a) === '7' && degree(b) === '6') || (degree(a) === '6' && degree(b) === '7');

/** What a chord changes of the one before it: "3 → b3", "+ 9". */
export function chordChange({ tones, parent }: TreeChord): string {
  if (!parent) return '';
  const now = tones.split(' ');
  const was = parent.tones.split(' ');
  const added = now.filter((t) => !was.includes(t));
  const out: string[] = [];
  for (const t of was.filter((x) => !now.includes(x))) {
    const i = added.findIndex((a) => sameDegree(t, a));
    out.push(i < 0 ? `− ${t}` : `${t} → ${added.splice(i, 1)[0]}`);
  }
  if (added.length) out.push(`+ ${added.join(' ')}`);
  return out.join(', ');
}

/** The same of a shape, which can also double a note or leave one out. */
export function shapeChange({ change, notes }: TreeShape): string {
  const label = (string: number) => notes.find((n) => n.string === string)!.label;
  const moved = [...change.moved];
  const added = moved.filter(([, was]) => !was).map(([s]) => label(s));
  return [
    ...moved.flatMap(([s, was]) => (was ? [`${was.label} → ${label(s)}`] : [])),
    ...(added.length ? [`+ ${added.join(' ')}`] : []),
    ...(change.gone.length ? [`− ${change.gone.map((n) => n.label).join(' ')}`] : []),
  ].join(', ');
}
