// The fretboard drill: guitar geometry, the practice box, rolling per-square
// stats, and how the next bag of notes is weighted. Shared by the web app and
// the Worker; pure functions only.

import { FLAT_NAMES, SHARP_NAMES, mod12, pitchClass } from './theory';

/** Open-string MIDI pitches from the lowest string up: E2 A2 D3 G3 B3 E4. */
export const STANDARD_TUNING: readonly number[] = [40, 45, 50, 55, 59, 64];
/** Most frets the board can show (fret 0 is the open string). */
export const FRET_COUNT = 24;
/** Fret counts the user can pick for the board, the largest being FRET_COUNT. */
export const FRET_COUNTS: readonly number[] = [12, 19, 20, 21, 22, 24];
/** Frets shown until the user picks a number. */
export const DEFAULT_FRETS = 22;

/** The fewest frets, of the FRET_COUNTS choices, that show every square in `cells` (keyed by cellKey). */
export function fretsToShow(cells: Readonly<Record<string, unknown>>): number {
  const top = Math.max(0, ...Object.keys(cells).map((k) => Number(k.split(':')[1])));
  return FRET_COUNTS.find((n) => n >= top) ?? FRET_COUNT;
}

export function isFretCount(v: unknown): v is number {
  return typeof v === 'number' && FRET_COUNTS.includes(v);
}

/**
 * A rectangle of the neck, edges included. Strings are numbered as guitarists
 * do: 1 is the highest-pitched string (drawn at the top), 6 the lowest.
 */
export interface FretBox {
  loString: number;
  hiString: number;
  loFret: number;
  hiFret: number;
}

/** Frets 5-8 on all six strings: the largest box with no repeated pitch in standard tuning. */
export const DEFAULT_BOX: FretBox = { loString: 1, hiString: 6, loFret: 5, hiFret: 8 };

export interface Cell {
  string: number;
  fret: number;
  midi: number;
}

/** MIDI pitch at a string (1 = highest) and fret. */
export function pitchAt(string: number, fret: number, tuning: readonly number[] = STANDARD_TUNING): number {
  return tuning[tuning.length - string] + fret;
}

export function cellKey(string: number, fret: number): string {
  return `${string}:${fret}`;
}

export function boxCells(box: FretBox, tuning: readonly number[] = STANDARD_TUNING): Cell[] {
  const cells: Cell[] = [];
  for (let s = box.loString; s <= box.hiString; s++) {
    for (let f = box.loFret; f <= box.hiFret; f++) cells.push({ string: s, fret: f, midi: pitchAt(s, f, tuning) });
  }
  return cells;
}

/** A box's place on the neck as text, e.g. 6-6:0-11 (strings, then frets). */
export function boxKey(b: FretBox): string {
  return `${b.loString}-${b.hiString}:${b.loFret}-${b.hiFret}`;
}

export function inBox(box: FretBox, string: number, fret: number): boolean {
  return string >= box.loString && string <= box.hiString && fret >= box.loFret && fret <= box.hiFret;
}

/** Frets in the All box: every note once per string. */
const ALL_FRETS = 12;

/** The All box: 12 frets across every string. Its notes are asked on a string, so it may repeat pitches. */
export function isAllBox(box: FretBox, tuning: readonly number[] = STANDARD_TUNING): boolean {
  return box.loString === 1 && box.hiString === tuning.length && box.hiFret - box.loFret + 1 === ALL_FRETS;
}

/**
 * A box is valid when it lies on the neck and holds no pitch twice (same note
 * and octave), so every note played maps to exactly one square. The All box is
 * the exception (see isAllBox).
 */
export function validBox(box: FretBox, tuning: readonly number[] = STANDARD_TUNING, frets = FRET_COUNT): boolean {
  if (!onNeck(box, tuning, frets)) return false;
  if (isAllBox(box, tuning)) return true;
  const cells = boxCells(box, tuning);
  return new Set(cells.map((c) => c.midi)).size === cells.length;
}

/** The box lies on the neck, edges in order (repeated pitches allowed). */
export function onNeck(box: FretBox, tuning: readonly number[] = STANDARD_TUNING, frets = FRET_COUNT): boolean {
  const { loString, hiString, loFret, hiFret } = box;
  if (![loString, hiString, loFret, hiFret].every(Number.isInteger)) return false;
  if (loString < 1 || hiString > tuning.length || loString > hiString) return false;
  return loFret >= 0 && hiFret <= frets && loFret <= hiFret;
}

/** Squares in the box that sound the same pitch (note and octave), one group per pitch heard more than once. */
export function repeatedPitches(box: FretBox, tuning: readonly number[] = STANDARD_TUNING): Cell[][] {
  const byMidi = new Map<number, Cell[]>();
  for (const c of boxCells(box, tuning)) {
    let list = byMidi.get(c.midi);
    if (!list) byMidi.set(c.midi, (list = []));
    list.push(c);
  }
  return [...byMidi.values()].filter((g) => g.length > 1);
}

export function isFretBox(v: unknown, tuning: readonly number[] = STANDARD_TUNING): v is FretBox {
  return !!v && typeof v === 'object' && validBox(v as FretBox, tuning);
}

/**
 * Slide the box toward the nut until it ends at or below fret `frets`, keeping
 * its size. A sideways shift raises every pitch by the same amount, so a box
 * with no repeated pitch stays that way. Returns the same box if it already fits.
 */
export function fitBox(box: FretBox, frets: number): FretBox {
  const over = box.hiFret - frets;
  if (over <= 0) return box;
  const d = Math.min(over, box.loFret);
  return { ...box, loFret: box.loFret - d, hiFret: box.hiFret - d };
}

/** The square inside the box that sounds this pitch, if any. */
export function cellForMidi(box: FretBox, midi: number, tuning: readonly number[] = STANDARD_TUNING): Cell | null {
  return boxCells(box, tuning).find((c) => c.midi === midi) ?? null;
}

/** Pitch classes present in the box, ascending. */
export function boxPitchClasses(box: FretBox, tuning: readonly number[] = STANDARD_TUNING): number[] {
  return [...new Set(boxCells(box, tuning).map((c) => mod12(c.midi)))].sort((a, b) => a - b);
}

const EDGES = ['loString', 'hiString', 'loFret', 'hiFret'] as const;

/**
 * Move each edge of `from` one step at a time toward `to`, keeping only steps
 * that leave the box valid. Dragging an edge past the limit stops it at the
 * largest valid box instead of refusing the whole move.
 */
export function stepToward(from: FretBox, to: FretBox, tuning: readonly number[] = STANDARD_TUNING, frets = FRET_COUNT): FretBox {
  let cur = { ...from };
  for (let moved = true; moved; ) {
    moved = false;
    for (const k of EDGES) {
      if (cur[k] === to[k]) continue;
      const next = { ...cur, [k]: cur[k] + Math.sign(to[k] - cur[k]) };
      if (validBox(next, tuning, frets)) {
        cur = next;
        moved = true;
      }
    }
  }
  return cur;
}

/** Box shapes to pick from: fixed sizes (frets x strings) that move but don't resize, or any box. */
export const BOX_SHAPES = ['12x1', '4x3', 'all', 'custom'] as const;
export type BoxShape = (typeof BOX_SHAPES)[number];
export type PresetShape = Exclude<BoxShape, 'custom'>;
const SHAPE_SIZE: Record<Exclude<PresetShape, 'all'>, { frets: number; strings: number }> = {
  '12x1': { frets: 12, strings: 1 },
  '4x3': { frets: 4, strings: 3 },
};

export function isBoxShape(v: unknown): v is BoxShape {
  return typeof v === 'string' && (BOX_SHAPES as readonly string[]).includes(v);
}

/** The preset whose size the box has, or custom. Not for All, whose size is the instrument's: it is always saved by name. */
export function shapeOf(box: FretBox): BoxShape {
  const frets = box.hiFret - box.loFret + 1;
  const strings = box.hiString - box.loString + 1;
  const hit = (Object.keys(SHAPE_SIZE) as (keyof typeof SHAPE_SIZE)[]).find((k) => SHAPE_SIZE[k].frets === frets && SHAPE_SIZE[k].strings === strings);
  return hit ?? 'custom';
}

/**
 * The box at a preset's size, kept by its corner on the lowest string and fret
 * and slid back onto the neck if needed. Where that would hold a pitch twice, the
 * nearest valid spot; null if the shape fits nowhere.
 */
export function shapeBox(
  box: FretBox,
  shape: PresetShape,
  tuning: readonly number[] = STANDARD_TUNING,
  frets = FRET_COUNT,
): FretBox | null {
  const n = tuning.length;
  const { frets: w, strings: h } = shape === 'all' ? { frets: ALL_FRETS, strings: n } : SHAPE_SIZE[shape];
  const at = (loString: number, loFret: number): FretBox => ({ loString, hiString: loString + h - 1, loFret, hiFret: loFret + w - 1 });
  const want = at(Math.min(n, Math.max(h, box.hiString)) - h + 1, Math.min(frets + 1 - w, Math.max(0, box.loFret)));
  if (validBox(want, tuning, frets)) return want;
  let best: FretBox | null = null;
  let bestD = Infinity;
  for (let s = 1; s + h - 1 <= n; s++) {
    for (let f = 0; f + w - 1 <= frets; f++) {
      const d = Math.abs(s - want.loString) + Math.abs(f - want.loFret);
      const b = at(s, f);
      if (d < bestD && validBox(b, tuning, frets)) [best, bestD] = [b, d];
    }
  }
  return best;
}

/** Shift the box by whole squares, stopping at the neck's edges or where it would repeat a pitch. */
export function shiftBox(
  box: FretBox,
  dString: number,
  dFret: number,
  tuning: readonly number[] = STANDARD_TUNING,
  frets = FRET_COUNT,
): FretBox {
  let cur = { ...box };
  const step = (ds: number, df: number) => {
    const next = { loString: cur.loString + ds, hiString: cur.hiString + ds, loFret: cur.loFret + df, hiFret: cur.hiFret + df };
    if (!validBox(next, tuning, frets)) return false;
    cur = next;
    return true;
  };
  for (let i = 0; i < Math.abs(dFret); i++) if (!step(0, Math.sign(dFret))) break;
  for (let i = 0; i < Math.abs(dString); i++) if (!step(Math.sign(dString), 0)) break;
  return cur;
}

/** A one-square step the box couldn't take because it would hold a pitch twice. */
export interface PitchBlock {
  /** The squares the step would have added (a row or column next to the box). */
  added: Cell[];
  /** The repeated pitches: each group pairs a square already in the box with the added one that sounds the same. */
  repeats: Cell[][];
}

/**
 * Why a drag or key press left the box at `at`, short of `want`: for each
 * direction it stopped in, the step one square further, when that step stays on
 * the neck but would repeat a pitch. Stops at the neck's edge aren't listed.
 * `move` says the whole box was moving rather than an edge.
 */
export function pitchBlocks(
  at: FretBox,
  want: FretBox,
  move: boolean,
  tuning: readonly number[] = STANDARD_TUNING,
  frets = FRET_COUNT,
): PitchBlock[] {
  const steps: FretBox[] = [];
  if (move) {
    const ds = Math.sign(want.loString - at.loString);
    const df = Math.sign(want.loFret - at.loFret);
    const shift = (s: number, f: number) => ({
      loString: at.loString + s,
      hiString: at.hiString + s,
      loFret: at.loFret + f,
      hiFret: at.hiFret + f,
    });
    if (ds) steps.push(shift(ds, 0));
    if (df) steps.push(shift(0, df));
  } else {
    for (const k of EDGES) if (at[k] !== want[k]) steps.push({ ...at, [k]: at[k] + Math.sign(want[k] - at[k]) });
  }
  const blocks: PitchBlock[] = [];
  for (const step of steps) {
    if (!onNeck(step, tuning, frets)) continue;
    const repeats = repeatedPitches(step, tuning);
    if (!repeats.length) continue;
    blocks.push({ added: boxCells(step, tuning).filter((c) => !inBox(at, c.string, c.fret)), repeats });
  }
  return blocks;
}

/**
 * Which notes the drill asks: the naturals only, or every note with black keys
 * named as flats, as sharps, or under both names.
 */
export const SPELLINGS = ['natural', 'flat', 'sharp', 'all'] as const;
export type Spelling = (typeof SPELLINGS)[number];

/** What 'all' was saved as before naturals-only was added. */
const LEGACY_ALL = 'both';

export function isSpelling(v: unknown): v is Spelling {
  return typeof v === 'string' && (SPELLINGS as readonly string[]).includes(v);
}

/** A saved spelling, including the old name for 'all'. */
export function isSavedSpelling(v: unknown): boolean {
  return isSpelling(v) || v === LEGACY_ALL;
}

/** A saved spelling read as a current one (old 'both' is 'all'). */
export function toSpelling(v: unknown): Spelling {
  return isSpelling(v) ? v : 'all';
}

/**
 * Names a pitch class is asked as: a black key gets its flat, its sharp, both,
 * or none at all when only naturals are drilled.
 */
export function spellings(pc: number, spelling: Spelling): string[] {
  const s = SHARP_NAMES[mod12(pc)];
  const f = FLAT_NAMES[mod12(pc)];
  if (s === f) return [s];
  return spelling === 'natural' ? [] : spelling === 'sharp' ? [s] : spelling === 'flat' ? [f] : [s, f];
}

/** Names to print for a pitch class: as asked, or both names for a black key the drill leaves out. */
export function labelNames(pc: number, spelling: Spelling): string[] {
  const asked = spellings(pc, spelling);
  return asked.length ? asked : spellings(pc, 'all');
}

/** Pitch classes of the box that the drill asks, ascending. */
export function drillPitchClasses(box: FretBox, spelling: Spelling, tuning: readonly number[] = STANDARD_TUNING): number[] {
  return boxPitchClasses(box, tuning).filter((pc) => spellings(pc, spelling).length > 0);
}

// ---------------------------------------------------------------------------
// Rolling stats: the last 30 tries of each square.

export const STATS_WINDOW = 30;

/**
 * Tries a name needs before its square counts as filled in: drawn solid on the
 * board, and weighted by its stats alone in the bag (see spelledCounts).
 */
export const FILL_TRIES = 20;

/** One answered target, reduced to what the fretboard needs. */
export interface FretTry {
  string: number;
  fret: number;
  /** The name the note was asked as: A# and Bb keep separate stats. */
  name: string;
  at: number;
  ms: number;
  /** Paused during this try: left out of the average time. */
  interrupted: boolean;
  /** Wrong notes played before the right one. */
  wrong: number;
  /** Size of the box it was played in (see boxSize); missing for answers saved without a box. */
  size?: string;
  /** Frets the hand moved for it (see walk.ts); null or missing: not known. */
  shift?: number | null;
}

/** A box's size as frets x strings, e.g. 12x1: answers in boxes of one size share stats under Data: This Box Size. */
export function boxSize(box: FretBox): string {
  return `${box.hiFret - box.loFret + 1}x${box.hiString - box.loString + 1}`;
}

/** The newest STATS_WINDOW tries of each box size (and of those with none): enough for any size's stats, or all sizes'. */
export function latestPerSize(tries: readonly FretTry[], n = STATS_WINDOW): FretTry[] {
  const kept = new Map<string | undefined, number>();
  return latest(tries, tries.length).filter((t) => {
    const seen = kept.get(t.size) ?? 0;
    kept.set(t.size, seen + 1);
    return seen < n;
  });
}

export interface CellStats {
  /** Tries counted (at most STATS_WINDOW). */
  n: number;
  /** Mean answer time over tries without a pause, ms. */
  meanMs: number | null;
  /** Share of tries with at least one wrong note first, 0..1. */
  errorRate: number;
}

/** What a try's stats are worked out from. */
export type Tried = Pick<FretTry, 'at' | 'ms' | 'interrupted' | 'wrong'>;

/** The most recent `STATS_WINDOW` tries, newest first. */
export function latest<T extends { at: number }>(tries: readonly T[], n = STATS_WINDOW): T[] {
  return [...tries].sort((a, b) => b.at - a.at).slice(0, n);
}

export function summarize(tries: readonly Tried[]): CellStats {
  const recent = latest(tries);
  const timed = recent.filter((t) => !t.interrupted);
  return {
    n: recent.length,
    meanMs: timed.length ? timed.reduce((s, t) => s + t.ms, 0) / timed.length : null,
    errorRate: recent.length ? recent.filter((t) => t.wrong > 0).length / recent.length : 0,
  };
}

/** Names a pitch class can be asked under: one for a natural, sharp then flat for a black key. */
export function enharmonicNames(pc: number): string[] {
  const s = SHARP_NAMES[mod12(pc)];
  const f = FLAT_NAMES[mod12(pc)];
  return s === f ? [s] : [s, f];
}

/** A square's tries under one name: '2:6/A#' and '2:6/Bb' are kept apart. */
export function spelledKey(string: number, fret: number, name: string): string {
  return `${cellKey(string, fret)}/${name}`;
}

/** Every try of a square, whatever name it was asked under. */
export function cellTries(
  string: number,
  fret: number,
  tries: ReadonlyMap<string, readonly FretTry[]>,
  tuning: readonly number[] = STANDARD_TUNING,
): FretTry[] {
  return enharmonicNames(pitchAt(string, fret, tuning)).flatMap((n) => tries.get(spelledKey(string, fret, n)) ?? []);
}

/**
 * Stats per note name, pooling the box's squares that sound it (newest 30 tries
 * across them). Tries are keyed by spelledKey; A# and Bb come out separately.
 */
export function statsBySpelling(
  box: FretBox,
  tries: ReadonlyMap<string, readonly FretTry[]>,
  tuning: readonly number[] = STANDARD_TUNING,
): Map<string, CellStats> {
  const pooled = new Map<string, FretTry[]>();
  for (const c of boxCells(box, tuning)) {
    for (const name of enharmonicNames(c.midi)) {
      let list = pooled.get(name);
      if (!list) pooled.set(name, (list = []));
      list.push(...(tries.get(spelledKey(c.string, c.fret, name)) ?? []));
    }
  }
  return new Map([...pooled].map(([name, list]) => [name, summarize(list)]));
}

// ---------------------------------------------------------------------------
// The bag: which notes come up, how often.

export const PER_NOTE = 4;
export const MIN_COPIES = 1;
export const MAX_COPIES = 8;

/** Every note the same number of times. */
export function evenCounts(pcs: readonly number[], perNote = PER_NOTE): Map<number, number> {
  return new Map(pcs.map((pc) => [pc, perNote]));
}

/**
 * How much each note needs work: its average time relative to the other notes,
 * raised by its error rate (a note missed half the time counts double). Notes
 * never tried count as weak (at least 1.5, and no less than the weakest note
 * tried), so with no history at all every note weighs the same.
 */
export function needWeights<K>(keys: readonly K[], stats: ReadonlyMap<K, CellStats>): Map<K, number> {
  const known = keys.filter((k) => (stats.get(k)?.n ?? 0) > 0);
  const timed = known.filter((k) => stats.get(k)!.meanMs != null);
  const refMs = timed.length ? timed.reduce((s, k) => s + stats.get(k)!.meanMs!, 0) / timed.length : 1;
  const weight = new Map<K, number>();
  for (const k of known) {
    const st = stats.get(k)!;
    weight.set(k, (st.meanMs == null ? 1 : st.meanMs / refMs) * (1 + 2 * st.errorRate));
  }
  const unknownWeight = Math.max(1.5, ...weight.values());
  for (const k of keys) if (!weight.has(k)) weight.set(k, unknownWeight);
  return weight;
}

/**
 * Copies per note (or interval shape) from its weight: the bag keeps its size
 * (`perNote` per note on average), and every note keeps at least MIN_COPIES and
 * at most MAX_COPIES.
 */
function countsFromWeights<K>(
  pcs: readonly K[],
  weight: ReadonlyMap<K, number>,
  perNote: number,
  floor: ReadonlyMap<K, number> = new Map(),
): Map<K, number> {
  const total = perNote * pcs.length;
  const sum = pcs.reduce((s, pc) => s + weight.get(pc)!, 0);
  const copies = (pc: K) =>
    Math.min(MAX_COPIES, Math.max(MIN_COPIES, floor.get(pc) ?? 0, Math.round((total * weight.get(pc)!) / sum)));
  return new Map(pcs.map((pc) => [pc, copies(pc)]));
}

/**
 * Every bag, by pitch class: each note gets copies in proportion to its need
 * weight (see needWeights), but never so many that the bag can't be ordered
 * without a back-to-back repeat (see capForNoRepeats; `lastPc` is the note asked
 * just before the bag).
 */
export function weightedCounts(
  pcs: readonly number[],
  stats: ReadonlyMap<number, CellStats>,
  perNote = PER_NOTE,
  lastPc: number | null = null,
): Map<number, number> {
  return capForNoRepeats(countsFromWeights(pcs, needWeights(pcs, stats), perNote), lastPc);
}

/**
 * Every bag, by note name, so a slow B♭ comes up more as B♭ than as A♯. Each
 * name gets a need weight from its own stats. A pitch class's share of the bag
 * comes from the mean weight of the names it is asked under (so a black key
 * asked both ways takes the same share as a natural), then its copies are split
 * between those names by weight, each name keeping at least one copy when there
 * are two or more. A single copy goes to one name at random, by weight.
 *
 * A name with fewer than FILL_TRIES tries gets at least the average copies per
 * name (the bag's usual size over the number of names), so every square fills
 * in at about the same pace. Its pitch class grows to make room, so the other
 * name keeps its own share; only a pitch class at its limit (MAX_COPIES, or
 * the no-repeat cap) takes the copies from the other name, down to one.
 */
export function spelledCounts(
  names: readonly string[],
  stats: ReadonlyMap<string, CellStats>,
  perNote = PER_NOTE,
  lastPc: number | null = null,
  rng: () => number = Math.random,
): Map<string, number> {
  const weight = needWeights(names, stats);
  const byPc = new Map<number, string[]>();
  for (const n of names) {
    const pc = pitchClass(n);
    byPc.set(pc, [...(byPc.get(pc) ?? []), n]);
  }
  const pcWeight = new Map([...byPc].map(([pc, ns]) => [pc, ns.reduce((s, n) => s + weight.get(n)!, 0) / ns.length]));
  const fill = Math.max(MIN_COPIES, Math.round((perNote * byPc.size) / names.length));
  const floor = (n: string) => ((stats.get(n)?.n ?? 0) < FILL_TRIES ? fill : MIN_COPIES);
  // Each name's share of its pitch class's usual copies, raised to its floor.
  const pcSum = [...pcWeight.values()].reduce((s, w) => s + w, 0);
  const pcFloor = new Map(
    [...byPc].map(([pc, ns]) => {
      const usual = Math.round((perNote * byPc.size * pcWeight.get(pc)!) / pcSum);
      const nsSum = ns.reduce((s, n) => s + weight.get(n)!, 0);
      return [pc, ns.reduce((s, n) => s + Math.max(floor(n), Math.round((usual * weight.get(n)!) / nsSum)), 0)];
    }),
  );
  const out = new Map<string, number>();
  for (const [pc, copies] of capForNoRepeats(countsFromWeights([...byPc.keys()], pcWeight, perNote, pcFloor), lastPc)) {
    const ns = byPc.get(pc)!;
    if (ns.length === 1) {
      out.set(ns[0], copies);
      continue;
    }
    splitByWeight(ns, copies, weight, out, rng);
    // Names still filling in: top up to their floor from the name with the most to spare.
    for (const n of ns) {
      while (out.get(n)! < floor(n)) {
        const donor = ns
          .filter((m) => m !== n && out.get(m)! > floor(m))
          .sort((a, b) => out.get(b)! - floor(b) - (out.get(a)! - floor(a)))[0];
        if (!donor) break;
        out.set(donor, out.get(donor)! - 1);
        out.set(n, out.get(n)! + 1);
      }
    }
  }
  return out;
}

/**
 * A bag of names that come in groups (the intervals one shape is asked as): a
 * group's share comes from the mean weight of its names, so three names together
 * come up as often as one alone, and its copies are split between them by weight.
 * Unlike spelledCounts, names with few tries get no extra copies: that would give
 * a group more the more names it has. Nor is a group held back to avoid repeats.
 */
export function groupedCounts<K>(
  names: readonly string[],
  stats: ReadonlyMap<string, CellStats>,
  group: (name: string) => K,
  perGroup: number,
  rng: () => number = Math.random,
): Map<string, number> {
  const weight = needWeights(names, stats);
  const groups = new Map<K, string[]>();
  for (const n of names) groups.set(group(n), [...(groups.get(group(n)) ?? []), n]);
  const mean = new Map([...groups].map(([g, ns]) => [g, ns.reduce((s, n) => s + weight.get(n)!, 0) / ns.length]));
  const out = new Map<string, number>();
  for (const [g, copies] of countsFromWeights([...groups.keys()], mean, perGroup)) {
    // In random order, so the copies left over by rounding don't always go to the same name.
    const ns = groups
      .get(g)!
      .map((n) => ({ n, r: rng() }))
      .sort((a, b) => a.r - b.r)
      .map((x) => x.n);
    splitByWeight(ns, copies, weight, out, rng);
  }
  return out;
}

/** A pitch class's copies split between its names by weight (see spelledCounts). */
function splitByWeight(
  ns: readonly string[],
  copies: number,
  weight: ReadonlyMap<string, number>,
  out: Map<string, number>,
  rng: () => number,
): void {
  const sum = ns.reduce((s, n) => s + weight.get(n)!, 0);
  if (copies < ns.length) {
    // Too few copies for every name: hand them out at random, by weight.
    for (const n of ns) out.set(n, 0);
    for (let i = 0; i < copies; i++) {
      let r = rng() * sum;
      const pick = ns.find((n) => (r -= weight.get(n)!) < 0) ?? ns[ns.length - 1];
      out.set(pick, out.get(pick)! + 1);
    }
    return;
  }
  let left = copies;
  ns.forEach((n, i) => {
    const rest = ns.length - 1 - i;
    const share = i === ns.length - 1 ? left : Math.round((copies * weight.get(n)!) / sum);
    const c = Math.min(left - rest, Math.max(1, share));
    out.set(n, c);
    left -= c;
  });
}

/**
 * A bag can be ordered with no note twice in a row only if no note has more
 * than one copy beyond all the others together, and the note asked just before
 * the bag (`lastPc`) no more than the others, since the bag can't open with it.
 * Lower a note that holds too much: each copy taken from it goes to the other
 * note furthest below its own share of the bag, as long as that note stays
 * under the one giving it up and under MAX_COPIES; otherwise the copy is
 * dropped and the bag shrinks by one. With a single note, repeats can't be
 * avoided and the counts are left alone.
 */
export function capForNoRepeats(counts: ReadonlyMap<number, number>, lastPc: number | null = null): Map<number, number> {
  const out = new Map(counts);
  if ([...out.values()].filter((n) => n > 0).length < 2) return out;
  for (;;) {
    const total = [...out.values()].reduce((s, n) => s + n, 0);
    const over = [...out].find(([pc, n]) => n > total - n + (pc === lastPc ? 0 : 1));
    if (!over) return out;
    const [pc, n] = over;
    out.set(pc, n - 1);
    let to: number | null = null;
    for (const [q, m] of out) {
      if (q === pc || m + 1 > Math.min(MAX_COPIES, n - 1)) continue;
      const share = m / Math.max(1, counts.get(q)!);
      if (to === null || share < out.get(to)! / Math.max(1, counts.get(to)!)) to = q;
    }
    if (to !== null) out.set(to, out.get(to)! + 1);
  }
}

// ---------------------------------------------------------------------------
// End-of-round summary (laid out like a typing test's results).

/** One right or wrong note played during a round, in order. */
export interface RoundEvent {
  /** Round clock when the note was picked (pauses left out), ms. */
  t: number;
  /** The name the note was asked as. */
  name: string;
  /** MIDI note played. */
  midi: number;
  /** The right note inside the box. False: a wrong note, or the right one outside the box. */
  ok: boolean;
  /** Intervals drill, whose names aren't notes: the right note in the wrong octave. */
  outside?: boolean;
  /** Right notes only: time taken, ms. */
  ms?: number;
  /** Right notes only: a pause cut into this answer (left out of times). */
  interrupted?: boolean;
  /** Right notes of the Fretboard drill: the square played. */
  square?: { string: number; fret: number };
}

/** One sample of the speed chart. */
export interface ChartPoint {
  /** End of the sample, seconds into the round. */
  t: number;
  /** Right notes per minute from the start to t. */
  avg: number;
  /**
   * Right notes per minute lately: each note counts less the longer ago it was
   * played, fading out over 2 × `window` seconds (so about `window` on average).
   */
  recent: number;
  /**
   * Wrong notes (and right notes outside the box) in runs of misses that ended
   * in this sample: a whole run counts in the sample of its last miss, so the
   * samples add up to every miss played.
   */
  wrong: number;
}

/** A note asked, as the note history lists it. */
export interface HistoryNote {
  name: string;
  /** Answered (false: the note still waiting when the round ended). */
  done: boolean;
  ms?: number;
  interrupted?: boolean;
  /** Notes picked before the right one: `outside` means the right note, outside the box. */
  misses: { midi: number; outside: boolean }[];
  /** The square it was played on (Fretboard drill). */
  square?: { string: number; fret: number };
}

export interface RoundSummary {
  right: number;
  /** Wrong notes. */
  wrong: number;
  /** The right note, played outside the box. */
  outside: number;
  /** Right picks over all picks, 0..1. */
  accuracy: number | null;
  /** Right notes per minute played. */
  perMinute: number | null;
  medianMs: number | null;
  /** 0..100: how even the answer times were (100 = all the same). */
  consistency: number | null;
  chart: ChartPoint[];
  /** About how far back, in seconds, each chart sample's `recent` rate looks. */
  window: number;
  history: HistoryNote[];
}

/** Most samples the chart draws; longer rounds sample every few seconds. */
const CHART_POINTS = 120;
/** Shortest look-back for the chart's recent rate, seconds. */
const RECENT_WINDOW = 5;

/**
 * Consistency from the spread of answer times: 100 * (1 - tanh(c + c³/3 + c⁵/5)),
 * where c is the coefficient of variation (the formula Monkeytype uses on its
 * per-second speeds). Needs two timed answers.
 */
export function consistency(times: readonly number[]): number | null {
  if (times.length < 2) return null;
  const mean = times.reduce((s, v) => s + v, 0) / times.length;
  if (mean <= 0) return null;
  const sd = Math.sqrt(times.reduce((s, v) => s + (v - mean) ** 2, 0) / times.length);
  const c = sd / mean;
  return 100 * (1 - Math.tanh(c + c ** 3 / 3 + c ** 5 / 5));
}

/** A miss that is the right note in the wrong place. */
const isOutside = (e: RoundEvent) => e.outside ?? mod12(e.midi) === pitchClass(e.name);

/** Summarize a round from its notes, in order, and the time played (ms). */
export function summarizeRound(events: readonly RoundEvent[], playedMs: number): RoundSummary {
  const right = events.filter((e) => e.ok);
  const misses = events.filter((e) => !e.ok);
  const outside = misses.filter(isOutside).length;
  const times = right.filter((e) => !e.interrupted && e.ms != null).map((e) => e.ms!);
  const sorted = [...times].sort((a, b) => a - b);
  const mid = sorted.length >> 1;

  // Speed chart: one sample per `step` seconds; a note picked in the grace
  // moment after the clock ran out goes in the last sample.
  const secs = Math.max(1, Math.ceil(playedMs / 1000));
  const step = Math.ceil(secs / CHART_POINTS);
  const window = Math.max(RECENT_WINDOW, step);
  const at = (e: RoundEvent) => Math.min(e.t, playedMs);
  // Each run of misses, as its last miss and its length.
  const runs: { last: RoundEvent; n: number }[] = [];
  let run = 0;
  events.forEach((e, i) => {
    run = e.ok ? 0 : run + 1;
    if (run && (i === events.length - 1 || events[i + 1].ok)) runs.push({ last: e, n: run });
  });
  const chart: ChartPoint[] = [];
  for (let s = step; ; s += step) {
    const t = Math.min(s, secs);
    const end = Math.min(t * 1000, Math.max(playedMs, 1));
    // Weights fall in a straight line from 1 now to 0 at 2 × window ago; divide
    // by the weights' total over the time played so far (less at the start).
    const fade = 2 * window * 1000;
    const span = Math.min(end, fade);
    const total = span - (span * span) / (2 * fade);
    const prev = chart.length ? chart[chart.length - 1].t * 1000 : -1;
    chart.push({
      t,
      avg: right.filter((e) => at(e) <= end).length / (end / 60_000),
      recent: right.filter((e) => at(e) <= end).reduce((s, e) => s + Math.max(0, 1 - (end - at(e)) / fade), 0) / (total / 60_000),
      wrong: runs.filter((r) => at(r.last) <= end && at(r.last) > prev).reduce((s, r) => s + r.n, 0),
    });
    if (t >= secs) break;
  }

  const history: HistoryNote[] = [];
  let pending: HistoryNote['misses'] = [];
  for (const e of events) {
    if (!e.ok) {
      pending.push({ midi: e.midi, outside: isOutside(e) });
      continue;
    }
    history.push({ name: e.name, done: true, ms: e.ms, interrupted: e.interrupted, misses: pending, ...(e.square ? { square: e.square } : {}) });
    pending = [];
  }
  const last = events[events.length - 1];
  if (pending.length) history.push({ name: last.name, done: false, misses: pending });

  return {
    right: right.length,
    wrong: misses.length - outside,
    outside,
    accuracy: events.length ? right.length / events.length : null,
    perMinute: playedMs >= 1000 ? right.length / (playedMs / 60_000) : null,
    medianMs: sorted.length ? (sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2) : null,
    consistency: consistency(times),
    chart: right.length + misses.length ? chart : [],
    window,
    history,
  };
}
