// The intervals drill: the shapes each interval can be played as, where they
// fit on the neck, and which prompt comes next. Shared by the web app and the
// Worker; pure functions only.

import {
  FRET_COUNT,
  STATS_WINDOW,
  cellKey,
  enharmonicNames,
  groupedCounts,
  pitchAt,
  summarize,
  type Cell,
  type CellStats,
} from './fretboard';
import { FLAT_NAMES, SHARP_NAMES, interval, mod12, pitchClass, spellInterval } from './theory';

/**
 * One way to play an interval, from the root's square: strings toward the
 * high-pitched side (negative: toward the low side), then frets up the neck. As
 * drawn on strings a fourth apart (E A D G); where a shape crosses guitar's G-B
 * pair, a third apart, its fret moves over by one (see answers).
 */
export type Shape = readonly [strings: number, frets: number];

const THIRD_MINOR: readonly Shape[] = [[0, 3], [1, -2], [-1, -4], [-2, 1]];
const SECOND: readonly Shape[] = [[0, 2], [1, -3], [-2, 0]];
const FLAT_SECOND: readonly Shape[] = [[0, 1], [1, -4], [2, 3], [-2, -1]];
const FOURTH: readonly Shape[] = [[1, 0], [-1, -2], [-2, 3]];
const TRITONE: readonly Shape[] = [[1, 1], [-1, -1]];
const SIXTH: readonly Shape[] = [[1, 4], [2, -1], [0, -3], [-1, 2]];
const FLAT_SIXTH: readonly Shape[] = [[1, 3], [2, -2], [0, -4], [-1, 1]];

/** Each interval's shapes: ascending ones first, then those below the root. A 9 is played where a 2 is, and so on. */
export const SHAPES: Readonly<Record<string, readonly Shape[]>> = {
  b2: FLAT_SECOND,
  '2': SECOND,
  '#2': THIRD_MINOR,
  b3: THIRD_MINOR,
  '3': [[0, 4], [1, -1], [-1, -3], [-2, 2]],
  '4': FOURTH,
  '#4': TRITONE,
  b5: TRITONE,
  '5': [[1, 2], [2, -3], [-1, 0]],
  '#5': FLAT_SIXTH,
  b6: FLAT_SIXTH,
  '6': SIXTH,
  b7: [[2, 0], [0, -2], [-1, 3]],
  '7': [[2, 1], [0, -1], [-1, 4], [-2, -3]],
  '8': [[2, 2], [-2, -2]],
  b9: FLAT_SECOND,
  '9': SECOND,
  '#9': THIRD_MINOR,
  '11': FOURTH,
  '#11': TRITONE,
  b13: FLAT_SIXTH,
  '13': SIXTH,
};

/** Every shape once, however many intervals are played as it (2 and 9), under its interval's plainest name. */
export const ALL_SHAPES: readonly { strings: number; frets: number; name: string }[] = [
  'b2', '2', 'b3', '3', '4', 'b5', '5', 'b6', '6', 'b7', '7', '8',
].flatMap((name) => SHAPES[name].map(([strings, frets]) => ({ strings, frets, name })));

export const shapeKey = (strings: number, frets: number) => `${strings}:${frets}`;

/** The interval a shapeKey sounds, as an intervalGroup. */
export function shapeGroup(key: string): number {
  const [strings, frets] = key.split(':').map(Number);
  return mod12(5 * strings + frets);
}

/** The shape an answer was played as: its strings and frets from the root (see Shape). */
export function intervalShape(
  root: { string: number; fret: number },
  answer: { string: number; fret: number },
  tuning: readonly number[],
): Shape {
  const strings = root.string - answer.string;
  return [strings, pitchAt(answer.string, answer.fret, tuning) - pitchAt(root.string, root.fret, tuning) - 5 * strings];
}

/** The intervals the drill can ask. */
export const DRILL_INTERVALS: readonly string[] = [
  'b2', '2', '#2', 'b3', '3', '4', '#4', 'b5', '5', '#5', 'b6', '6', 'b7', '7', '8', 'b9', '9', '#9', '11', '#11', 'b13', '13',
];
const FOUNDATIONAL = ['3', '5', '7', '8', 'b3', 'b5', 'b7'];
const CORE = [...FOUNDATIONAL, '2', '9', '4', '11', '6', '13'];
const inOrder = (list: readonly string[]) => DRILL_INTERVALS.filter((i) => list.includes(i));
export const INTERVAL_PRESETS = {
  foundational: inOrder(FOUNDATIONAL),
  core: inOrder(CORE),
  all: DRILL_INTERVALS,
} as const;
export type IntervalPreset = keyof typeof INTERVAL_PRESETS;

export function isDrillInterval(v: unknown): v is string {
  return typeof v === 'string' && DRILL_INTERVALS.includes(v);
}

/** Intervals that sound the same (4 and 11, b3 and #2 and #9) share a group: their distance from the root, 0..11. */
export function intervalGroup(name: string): number {
  return mod12(interval(name).semitones);
}

/** Frets drawn either side of the root; an answer further off than this is never asked. */
export const REACH = 4;
/** The same for an answer two strings away, where four frets is too big a stretch (the b2 and 7, across guitar's G-B pair). */
const REACH_TWO_STRINGS = 3;
/** Frets the root can be on: each note once per string, no open strings. */
export const ROOT_FRETS: readonly number[] = Array.from({ length: 12 }, (_, i) => i + 1);

export function isRootFret(v: unknown): v is number {
  return typeof v === 'number' && ROOT_FRETS.includes(v);
}

/** The square a shape lands on from a root, if it fits there. */
export function answerAt([strings, frets]: Shape, root: { string: number; fret: number }, tuning: readonly number[]): Cell | null {
  // Strings count from the highest, so toward the high side is down in number.
  const string = root.string - strings;
  if (string < 1 || string > tuning.length) return null;
  const midi = pitchAt(root.string, root.fret, tuning) + 5 * strings + frets;
  const fret = midi - pitchAt(string, 0, tuning);
  const reach = Math.abs(strings) >= 2 ? REACH_TWO_STRINGS : REACH;
  return fret >= 0 && fret <= FRET_COUNT && Math.abs(fret - root.fret) <= reach ? { string, fret, midi } : null;
}

/** The squares an interval can be asked on from a root, one per string at most. */
export function answers(name: string, root: { string: number; fret: number }, tuning: readonly number[]): Cell[] {
  return SHAPES[name].flatMap((shape) => answerAt(shape, root, tuning) ?? []);
}

/** The fret an answer's shape would put it at if every pair of strings were a fourth apart: one off across guitar's G-B pair. */
export function fourthsFret({ from, answer }: Pick<Prompt, 'from' | 'answer'>): number {
  return from.fret + (answer.midi - from.midi) - 5 * (from.string - answer.string);
}

/** Where the roots can be: every string at the chosen frets, or wherever the chosen notes are. */
export type RootChoice = { by: 'fret'; frets: readonly number[] } | { by: 'note'; roots: readonly string[] };

/** What the bag holds: a shape, and the interval to ask it as. */
export interface Ask {
  interval: string;
  shape: Shape;
}

/** A shape under one of its names: a 9 has its own stats from a 2 played the same way. */
export const askKey = (interval: string, shape: Shape) => `${interval}/${shapeKey(...shape)}`;

export interface Prompt extends Ask {
  /** The root's name: as chosen, or (asked by fret) the one that spells the answer most simply. */
  root: string;
  from: Cell;
  answer: Cell;
}

/** The root name that gives the answer the fewest sharps or flats (the sharp when equal). */
export function simplestRoot(midi: number, name: string): string {
  const names = enharmonicNames(midi);
  const cost = (r: string) => [...spellInterval(r, name).slice(1)].reduce((n, c) => n + (c === 'x' ? 2 : 1), 0);
  return names.length > 1 && cost(names[1]) < cost(names[0]) ? names[1] : names[0];
}

const pickOne = <T>(list: readonly T[], rng: () => number): T => list[Math.min(list.length - 1, Math.floor(rng() * list.length))];

/** Every place a shape can be asked: the root squares it fits from, with the square it lands on. */
function places(shape: Shape, choice: RootChoice, tuning: readonly number[]): { from: Cell; answer: Cell }[] {
  const pcs = choice.by === 'note' ? new Set(choice.roots.map(pitchClass)) : null;
  const frets = choice.by === 'fret' ? choice.frets : ROOT_FRETS;
  const out: { from: Cell; answer: Cell }[] = [];
  for (let string = 1; string <= tuning.length; string++) {
    for (const fret of frets) {
      const midi = pitchAt(string, fret, tuning);
      if (pcs && !pcs.has(mod12(midi))) continue;
      const answer = answerAt(shape, { string, fret }, tuning);
      if (answer) out.push({ from: { string, fret, midi }, answer });
    }
  }
  return out;
}

/** Each interval in each of its shapes that fits somewhere among the chosen roots. */
export function askable(names: readonly string[], choice: RootChoice, tuning: readonly number[]): Ask[] {
  return names.flatMap((interval) =>
    SHAPES[interval].filter((shape) => places(shape, choice, tuning).length > 0).map((shape) => ({ interval, shape })),
  );
}

/**
 * A place to ask a shape (one from `askable`): any root square it fits from, at
 * random. Where there is a choice, neither the root's square, nor (by note) its
 * note, nor the pitch to play is the one just asked. A note chosen under both
 * its names comes up as often as any other.
 */
export function drawPrompt(
  { interval: name, shape }: Ask,
  choice: RootChoice,
  tuning: readonly number[],
  last: Prompt | null = null,
  rng: () => number = Math.random,
): Prompt {
  let all = places(shape, choice, tuning);
  const prefer = (ok: (p: { from: Cell; answer: Cell }) => boolean) => {
    const some = all.filter(ok);
    if (some.length) all = some;
  };
  if (last) {
    prefer((p) => cellKey(p.from.string, p.from.fret) !== cellKey(last.from.string, last.from.fret));
    if (choice.by === 'note') prefer((p) => mod12(p.from.midi) !== mod12(last.from.midi));
    prefer((p) => p.answer.midi !== last.answer.midi);
  }
  // By note: the note first, so each comes up equally often however many squares it has.
  if (choice.by === 'note') {
    const pc = pickOne([...new Set(all.map((p) => mod12(p.from.midi)))], rng);
    all = all.filter((p) => mod12(p.from.midi) === pc);
  }
  const at = pickOne(all, rng);
  const root =
    choice.by === 'note'
      ? pickOne(choice.roots.filter((r) => pitchClass(r) === mod12(at.from.midi)), rng)
      : simplestRoot(at.from.midi, name);
  return { interval: name, shape, root, ...at };
}

// ---------------------------------------------------------------------------
// Rolling stats per shape and name, and the bag they weight.

/** The bag's usual size. With many shapes it is longer (MIN_PER_SHAPE of each), with few shorter (MAX_PER_SHAPE of each). */
const BAG_SIZE = 40;
const MIN_PER_SHAPE = 2;
const MAX_PER_SHAPE = 4;

/** Copies of each shape in a bag, on average. */
export function perShape(shapes: number): number {
  return Math.min(MAX_PER_SHAPE, Math.max(MIN_PER_SHAPE, Math.round(BAG_SIZE / shapes)));
}

/** One answered interval, reduced to what the bag's weights need: its name and shape (see Shape). */
export interface ShapeTry {
  interval: string;
  strings: number;
  frets: number;
  at: number;
  ms: number;
  /** Paused during this try: left out of the average time. */
  interrupted: boolean;
  /** Wrong notes played before the right one. */
  wrong: number;
}

const tryKey = (t: ShapeTry) => askKey(t.interval, [t.strings, t.frets]);

/** Stats over the newest STATS_WINDOW tries of each shape under each name, by askKey. */
function statsByAsk(tries: readonly ShapeTry[]): Map<string, CellStats> {
  const by = new Map<string, ShapeTry[]>();
  for (const t of tries) by.set(tryKey(t), [...(by.get(tryKey(t)) ?? []), t]);
  return new Map([...by].map(([key, list]) => [key, summarize(list)]));
}

/** The newest `n` tries of each shape under each name. */
export function latestPerAsk(tries: readonly ShapeTry[], n = STATS_WINDOW): ShapeTry[] {
  const kept = new Map<string, number>();
  return [...tries]
    .sort((a, b) => b.at - a.at)
    .filter((t) => {
      const seen = kept.get(tryKey(t)) ?? 0;
      kept.set(tryKey(t), seen + 1);
      return seen < n;
    });
}

/**
 * The next bag, not yet in order: shapes that need work get more copies, and with
 * no history each gets the same. A shape that several chosen intervals share (2
 * and 9) gets no more for it: its copies are split between the names, more to the
 * weaker one.
 */
export function shapeBag(asks: readonly Ask[], tries: readonly ShapeTry[], rng: () => number = Math.random): Ask[] {
  const byKey = new Map(asks.map((a) => [askKey(a.interval, a.shape), a]));
  const shapeOf = (key: string) => shapeKey(...byKey.get(key)!.shape);
  const keys = [...byKey.keys()];
  const counts = groupedCounts(keys, statsByAsk(tries), shapeOf, perShape(new Set(keys.map(shapeOf)).size), rng);
  return [...counts].flatMap(([key, n]) => Array<Ask>(n).fill(byKey.get(key)!));
}

/** Whether a record's squares and names agree: the root's name on its square, the interval's note on the one played. */
export function validPlace(
  root: string,
  name: string,
  from: { string: number; fret: number },
  answer: { string: number; fret: number },
  tuning: readonly number[],
): boolean {
  return (
    isDrillInterval(name) &&
    [SHARP_NAMES, FLAT_NAMES].some((l) => l[mod12(pitchAt(from.string, from.fret, tuning))] === root) &&
    answers(name, from, tuning).some((a) => a.string === answer.string && a.fret === answer.fret)
  );
}
