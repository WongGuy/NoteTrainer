// The fretboard drill: guitar geometry, the practice box, rolling per-square
// stats, and how the next bag of notes is weighted. Shared by the web app and
// the Worker; pure functions only.

import { FLAT_NAMES, SHARP_NAMES, mod12 } from './theory';

/** Open-string MIDI pitches from the lowest string up: E2 A2 D3 G3 B3 E4. */
export const STANDARD_TUNING: readonly number[] = [40, 45, 50, 55, 59, 64];
/** Most frets the board can show (fret 0 is the open string). */
export const FRET_COUNT = 24;
/** Fret counts the user can pick for the board, the largest being FRET_COUNT. */
export const FRET_COUNTS: readonly number[] = [12, 19, 20, 21, 22, 24];
/** Frets shown until the user picks a number. */
export const DEFAULT_FRETS = 22;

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

export function inBox(box: FretBox, string: number, fret: number): boolean {
  return string >= box.loString && string <= box.hiString && fret >= box.loFret && fret <= box.hiFret;
}

/**
 * A box is valid when it lies on the neck and holds no pitch twice (same note
 * and octave), so every note played maps to exactly one square.
 */
export function validBox(box: FretBox, tuning: readonly number[] = STANDARD_TUNING, frets = FRET_COUNT): boolean {
  if (!onNeck(box, tuning, frets)) return false;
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

export function isFretBox(v: unknown): v is FretBox {
  return !!v && typeof v === 'object' && validBox(v as FretBox);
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

export const SPELLINGS = ['both', 'sharp', 'flat'] as const;
export type Spelling = (typeof SPELLINGS)[number];

export function isSpelling(v: unknown): v is Spelling {
  return typeof v === 'string' && (SPELLINGS as readonly string[]).includes(v);
}

/** Names a pitch class may be shown as: a black key gets its sharp, its flat, or both. */
export function spellings(pc: number, spelling: Spelling): string[] {
  const s = SHARP_NAMES[mod12(pc)];
  const f = FLAT_NAMES[mod12(pc)];
  if (s === f) return [s];
  return spelling === 'sharp' ? [s] : spelling === 'flat' ? [f] : [s, f];
}

// ---------------------------------------------------------------------------
// Rolling stats: the last 30 tries of each square.

export const STATS_WINDOW = 30;

/** One answered target, reduced to what the fretboard needs. */
export interface FretTry {
  string: number;
  fret: number;
  at: number;
  ms: number;
  /** Paused during this try: left out of the average time. */
  interrupted: boolean;
  /** Wrong notes played before the right one. */
  wrong: number;
}

export interface CellStats {
  /** Tries counted (at most STATS_WINDOW). */
  n: number;
  /** Mean answer time over tries without a pause, ms. */
  meanMs: number | null;
  /** Share of tries with at least one wrong note first, 0..1. */
  errorRate: number;
}

/** The most recent `STATS_WINDOW` tries, newest first. */
export function latest(tries: readonly FretTry[], n = STATS_WINDOW): FretTry[] {
  return [...tries].sort((a, b) => b.at - a.at).slice(0, n);
}

export function summarize(tries: readonly FretTry[]): CellStats {
  const recent = latest(tries);
  const timed = recent.filter((t) => !t.interrupted);
  return {
    n: recent.length,
    meanMs: timed.length ? timed.reduce((s, t) => s + t.ms, 0) / timed.length : null,
    errorRate: recent.length ? recent.filter((t) => t.wrong > 0).length / recent.length : 0,
  };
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
 * Every bag: the bag keeps its size (`perNote` per note on average), but each
 * note gets copies in proportion to how much it needs work: its average time
 * relative to the other notes, raised by its error rate (a note missed half the
 * time counts double). Notes never tried count as weak, so with no history at
 * all every note gets the same share. Every note keeps at
 * least MIN_COPIES and at most MAX_COPIES, and no note gets so many that the
 * bag can't be ordered without a back-to-back repeat (see capForNoRepeats;
 * `lastPc` is the note asked just before the bag).
 */
export function weightedCounts(
  pcs: readonly number[],
  stats: ReadonlyMap<number, CellStats>,
  perNote = PER_NOTE,
  lastPc: number | null = null,
): Map<number, number> {
  const known = pcs.filter((pc) => (stats.get(pc)?.n ?? 0) > 0);
  const timed = known.filter((pc) => stats.get(pc)!.meanMs != null);
  const refMs = timed.length ? timed.reduce((s, pc) => s + stats.get(pc)!.meanMs!, 0) / timed.length : 1;
  const weight = new Map<number, number>();
  for (const pc of known) {
    const st = stats.get(pc)!;
    weight.set(pc, (st.meanMs == null ? 1 : st.meanMs / refMs) * (1 + 2 * st.errorRate));
  }
  const unknownWeight = Math.max(1.5, ...weight.values());
  for (const pc of pcs) if (!weight.has(pc)) weight.set(pc, unknownWeight);
  const total = perNote * pcs.length;
  const sum = [...weight.values()].reduce((s, w) => s + w, 0);
  return capForNoRepeats(
    new Map(
      pcs.map((pc) => [pc, Math.min(MAX_COPIES, Math.max(MIN_COPIES, Math.round((total * weight.get(pc)!) / sum)))]),
    ),
    lastPc,
  );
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

/** Stats per pitch class, pooling the box's squares that sound it (newest 30 tries across them). */
export function statsByPitchClass(
  box: FretBox,
  triesByCell: ReadonlyMap<string, readonly FretTry[]>,
  tuning: readonly number[] = STANDARD_TUNING,
): Map<number, CellStats> {
  const pooled = new Map<number, FretTry[]>();
  for (const c of boxCells(box, tuning)) {
    const pc = mod12(c.midi);
    let list = pooled.get(pc);
    if (!list) pooled.set(pc, (list = []));
    list.push(...(triesByCell.get(cellKey(c.string, c.fret)) ?? []));
  }
  return new Map([...pooled].map(([pc, list]) => [pc, summarize(list)]));
}

// ---------------------------------------------------------------------------
// End-of-round summary.

export interface RoundAnswer {
  targetPc: number;
  responseMs: number;
  interrupted: boolean;
}

export interface RoundSummary {
  answered: number;
  wrong: number;
  /** Right picks over all picks, 0..1. */
  accuracy: number | null;
  medianMs: number | null;
  /** Up to three notes with the slowest average this round, slowest first. */
  slowest: { pc: number; ms: number }[];
}

export function summarizeRound(answers: readonly RoundAnswer[], wrong: number): RoundSummary {
  const timed = answers.filter((a) => !a.interrupted);
  const sorted = timed.map((a) => a.responseMs).sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const byPc = new Map<number, number[]>();
  for (const a of timed) {
    let list = byPc.get(a.targetPc);
    if (!list) byPc.set(a.targetPc, (list = []));
    list.push(a.responseMs);
  }
  const means = [...byPc].map(([pc, ms]) => ({ pc, ms: ms.reduce((s, v) => s + v, 0) / ms.length }));
  return {
    answered: answers.length,
    wrong,
    accuracy: answers.length + wrong ? answers.length / (answers.length + wrong) : null,
    medianMs: sorted.length ? (sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2) : null,
    slowest: means.length > 1 ? means.sort((a, b) => b.ms - a.ms).slice(0, 3) : [],
  };
}
