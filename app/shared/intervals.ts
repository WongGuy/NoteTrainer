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
const FLAT_SECOND: readonly Shape[] = [[0, 1], [1, -4], [-2, -1]];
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
  '7': [[2, 1], [0, -1], [-1, 4]],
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
  'b2', '2', 'b3', '3', '4', 'b5', '5', 'b6', '6', 'b7', '7',
].flatMap((name) => SHAPES[name].map(([strings, frets]) => ({ strings, frets, name })));

export const shapeKey = (strings: number, frets: number) => `${strings}:${frets}`;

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
  'b2', '2', '#2', 'b3', '3', '4', '#4', 'b5', '5', '#5', 'b6', '6', 'b7', '7', 'b9', '9', '#9', '11', '#11', 'b13', '13',
];
const FOUNDATIONAL = ['3', '5', '7', 'b3', 'b5', 'b7'];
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
/** Frets the root can be on: each note once per string, no open strings. */
export const ROOT_FRETS: readonly number[] = Array.from({ length: 12 }, (_, i) => i + 1);

export function isRootFret(v: unknown): v is number {
  return typeof v === 'number' && ROOT_FRETS.includes(v);
}

/** The squares an interval can be asked on from a root, one per string at most. */
export function answers(name: string, root: { string: number; fret: number }, tuning: readonly number[]): Cell[] {
  const from = pitchAt(root.string, root.fret, tuning);
  return SHAPES[name].flatMap(([strings, frets]) => {
    // Strings count from the highest, so toward the high side is down in number.
    const string = root.string - strings;
    if (string < 1 || string > tuning.length) return [];
    const midi = from + 5 * strings + frets;
    const fret = midi - pitchAt(string, 0, tuning);
    return fret >= 0 && fret <= FRET_COUNT && Math.abs(fret - root.fret) <= REACH ? [{ string, fret, midi }] : [];
  });
}

/** The fret an answer's shape would put it at if every pair of strings were a fourth apart: one off across guitar's G-B pair. */
export function fourthsFret({ from, answer }: Pick<Prompt, 'from' | 'answer'>): number {
  return from.fret + (answer.midi - from.midi) - 5 * (from.string - answer.string);
}

/** Where the roots can be: every string at the chosen frets, or wherever the chosen notes are. */
export type RootChoice = { by: 'fret'; frets: readonly number[] } | { by: 'note'; roots: readonly string[] };

export interface Prompt {
  interval: string;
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

/**
 * A place to ask an interval: a root square at random, then one of the shapes
 * that fit there. Where there is a choice, neither the root's square, nor (by
 * note) its note, nor the pitch to play is the one just asked. A note chosen
 * under both its names comes up as often as any other.
 */
export function drawPrompt(
  name: string,
  choice: RootChoice,
  tuning: readonly number[],
  last: Prompt | null = null,
  rng: () => number = Math.random,
): Prompt {
  const pcs = choice.by === 'note' ? new Set(choice.roots.map(pitchClass)) : null;
  const frets = choice.by === 'fret' ? choice.frets : ROOT_FRETS;
  let all: { from: Cell; answer: Cell }[] = [];
  for (let string = 1; string <= tuning.length; string++) {
    for (const fret of frets) {
      const midi = pitchAt(string, fret, tuning);
      if (pcs && !pcs.has(mod12(midi))) continue;
      for (const answer of answers(name, { string, fret }, tuning)) all.push({ from: { string, fret, midi }, answer });
    }
  }
  const prefer = (ok: (p: { from: Cell; answer: Cell }) => boolean) => {
    const some = all.filter(ok);
    if (some.length) all = some;
  };
  if (last) {
    prefer((p) => cellKey(p.from.string, p.from.fret) !== cellKey(last.from.string, last.from.fret));
    if (pcs) prefer((p) => mod12(p.from.midi) !== mod12(last.from.midi));
    prefer((p) => p.answer.midi !== last.answer.midi);
  }
  // By note: the note first, so each comes up equally often however many shapes fit it.
  if (pcs) {
    const pc = pickOne([...new Set(all.map((p) => mod12(p.from.midi)))], rng);
    all = all.filter((p) => mod12(p.from.midi) === pc);
  }
  const from = pickOne([...new Set(all.map((p) => cellKey(p.from.string, p.from.fret)))], rng);
  const at = pickOne(all.filter((p) => cellKey(p.from.string, p.from.fret) === from), rng);
  const root =
    choice.by === 'note'
      ? pickOne(choice.roots.filter((r) => pitchClass(r) === mod12(at.from.midi)), rng)
      : simplestRoot(at.from.midi, name);
  return { interval: name, root, ...at };
}

// ---------------------------------------------------------------------------
// Rolling stats per interval, and the bag they weight.

/** One answered interval, reduced to what the bag's weights need. */
export interface IntervalTry {
  interval: string;
  at: number;
  ms: number;
  /** Paused during this try: left out of the average time. */
  interrupted: boolean;
  /** Wrong notes played before the right one. */
  wrong: number;
}

/** Each interval's stats over its newest STATS_WINDOW tries (4 and 11 apart). */
export function statsByInterval(tries: readonly IntervalTry[]): Map<string, CellStats> {
  const by = new Map<string, IntervalTry[]>();
  for (const t of tries) by.set(t.interval, [...(by.get(t.interval) ?? []), t]);
  return new Map([...by].map(([name, list]) => [name, summarize(list)]));
}

/** The newest `n` tries of each interval. */
export function latestPerInterval(tries: readonly IntervalTry[], n = STATS_WINDOW): IntervalTry[] {
  const kept = new Map<string, number>();
  return [...tries]
    .sort((a, b) => b.at - a.at)
    .filter((t) => {
      const seen = kept.get(t.interval) ?? 0;
      kept.set(t.interval, seen + 1);
      return seen < n;
    });
}

/** Copies of each interval in the next bag: groups that need work get more, and a group's copies are split between its names. */
export function intervalCounts(
  names: readonly string[],
  stats: ReadonlyMap<string, CellStats>,
  lastGroup: number | null = null,
  rng: () => number = Math.random,
): Map<string, number> {
  return groupedCounts(names, stats, intervalGroup, lastGroup, rng);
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
