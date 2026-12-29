// Calibration's choices: from a recording of known playing, the detection settings
// that hear it best. The recording is replayed through the detector with each
// candidate (audio/replay.ts), so what is scored is the detector itself.
//
// Calibrated: noise gate, pick threshold and pitch strictness; the repeat window
// only when one pick reads as two, the octave check only when a string reads in the
// wrong octave. The rest is left as the user has it.

import type { DetectorParams } from './audio/params';
import type { Replayed, ReplayNote } from './audio/replay';

/** A stretch of the recording, in frames from its start. */
export type Span = [from: number, to: number];

/** Each open string picked once. */
export interface Played {
  span: Span;
  /** What was picked, and when. */
  picks: ReplayNote[];
  /** Strings that weren't heard: whatever they gave is left out. */
  skipped: number[];
}

/** Some raw input: `first` is the device frame of its first sample. */
export interface Chunk {
  first: number;
  samples: Float32Array;
}

/**
 * The chunks that hold `spans` (in device frames), put together without what lies
 * between them, and where a device frame ended up. `before` frames are kept ahead of
 * each span, so what the detector makes of the cut is over by the time it starts.
 */
export function join(chunks: Chunk[], spans: Span[], before: number): { samples: Float32Array; at: (frame: number) => number } {
  const kept: (Chunk & { to: number })[] = [];
  let length = 0;
  for (const c of chunks) {
    if (!holds(c, spans, before)) continue;
    kept.push({ ...c, to: length });
    length += c.samples.length;
  }
  const samples = new Float32Array(length);
  for (const c of kept) samples.set(c.samples, c.to);
  return {
    samples,
    at: (frame) => {
      const c = kept.filter((x) => x.first <= frame).at(-1) ?? kept[0];
      return c ? c.to + Math.max(0, Math.min(c.samples.length, frame - c.first)) : 0;
    },
  };
}

export const holds = (c: Chunk, spans: Span[], before: number) =>
  spans.some(([from, to]) => c.first < to && c.first + c.samples.length > from - before);

export interface Recording {
  sampleRate: number;
  /** Nothing played. */
  silence: Span;
  /** The open strings, then the same softly. */
  normal: Played;
  soft: Played;
  /** The hand sliding along the strings: nothing here is a note. */
  hand: Span;
}

export interface Score {
  picks: number;
  /** Picks heard, in any octave. */
  heard: number;
  /** Of those, heard in the wrong octave. */
  octave: number;
  /** Notes nobody played. */
  extra: number;
  /** Of those, a pick read a second time. */
  double: number;
}

export type Changes = Partial<DetectorParams>;

export interface Calibrated {
  /** Only what differs from the settings it started from. */
  changes: Changes;
  before: Score;
  after: Score;
  clipped: boolean;
  /** Soft notes are about as quiet as the noise. */
  tooQuiet: boolean;
}

const ONSET_DB = [4, 5, 6, 7, 8, 10, 12];
const YIN = [0.02, 0.03, 0.05, 0.08, 0.12, 0.15];
const REPEAT_MS = [160, 200, 250];

/** Room between the noise and the gate, and between the gate and the softest note's peak, dB. */
const ABOVE_NOISE = 6;
const BELOW_NOTES = 8;

/** Where a pick's note may start, around when it was heard live, ms (the scrape before, the real attack after). */
const EARLY_MS = 100;
const LATE_MS = 300;
/** A second note of the same string this soon is the same pick. */
const DOUBLE_MS = 400;

/** What a missed note costs, in made-up notes. Sliding on purpose makes more noise than playing does, so a miss weighs more. */
const MISS = 3;

/** Settings that hear as much as possible, to follow the playing live whatever the user's own are. */
export const sensitive = (noiseDb: number): Changes => ({
  gateDb: Math.round(Math.min(-20, noiseDb + ABOVE_NOISE)),
  onsetDb: 5,
  yinThreshold: 0.15,
});

/** 0: the string's own note; ±12: an octave off; null: another note. A string may be up to a semitone out of tune. */
export function octaveOff(midi: number, string: number): 0 | 12 | -12 | null {
  for (const o of [0, 12, -12] as const) if (Math.abs(midi - string - o) < 1) return o;
  return null;
}

/** The noise: the level it stays under 90% of the time, dBFS. */
export function noiseLevel(level: ArrayLike<number>): number {
  const sorted = Array.from(level).sort((a, b) => a - b);
  return Math.max(-90, sorted[Math.floor(sorted.length * 0.9)] ?? -90);
}

const within = (n: ReplayNote, [from, to]: Span) => n.frame >= from && n.frame < to;

export function score(notes: ReplayNote[], r: Recording): Score {
  const ms = r.sampleRate / 1000;
  const s: Score = { picks: 0, heard: 0, octave: 0, extra: 0, double: 0 };
  for (const p of [r.normal, r.soft]) {
    const left = new Set(notes.filter((n) => within(n, p.span)));
    for (const pick of p.picks) {
      s.picks++;
      const near = [...left].filter((n) => n.frame > pick.frame - EARLY_MS * ms && n.frame < pick.frame + LATE_MS * ms);
      const hit = near.find((n) => octaveOff(n.midi, pick.midi) === 0) ?? near.find((n) => octaveOff(n.midi, pick.midi) !== null);
      if (!hit) continue;
      left.delete(hit);
      s.heard++;
      if (octaveOff(hit.midi, pick.midi) !== 0) s.octave++;
    }
    for (const n of left) {
      if (p.skipped.some((m) => octaveOff(n.midi, m) !== null)) continue;
      const own = p.picks.filter((x) => octaveOff(n.midi, x.midi) !== null);
      if (own.some((x) => Math.abs(n.frame - x.frame) < DOUBLE_MS * ms)) s.double++;
      // Picked before it was heard live, so picked again: a real note.
      else if (own.some((x) => n.frame < x.frame)) continue;
      s.extra++;
    }
  }
  s.extra += notes.filter((n) => within(n, r.silence) || within(n, r.hand)).length;
  return s;
}

const cost = (s: Score) => MISS * (s.picks - s.heard) + s.octave + s.extra;

/** Between the noise and the softest note. A gate already there stays. */
export function gateFor(noiseDb: number, softestDb: number, current: number): { gateDb: number; tooQuiet: boolean } {
  const lo = noiseDb + ABOVE_NOISE;
  const hi = softestDb - BELOW_NOTES;
  const tooQuiet = lo > hi;
  if (!tooQuiet && current >= lo && current <= hi) return { gateDb: current, tooQuiet };
  return { gateDb: Math.max(-100, Math.min(0, Math.round(tooQuiet ? Math.min((noiseDb + softestDb) / 2, softestDb - 3) : (lo + hi) / 2))), tooQuiet };
}

export async function calibrate(
  r: Recording,
  current: DetectorParams,
  defaults: DetectorParams,
  replay: (p: DetectorParams) => Promise<Replayed>,
  onProgress: (done: number) => void = () => {},
): Promise<Calibrated> {
  const total = ONSET_DB.length * YIN.length;
  let runs = 0;
  const attempt = async (p: DetectorParams) => {
    const s = score((await replay(p)).notes, r);
    onProgress(Math.min(1, ++runs / total));
    return s;
  };

  const heard = await replay(current);
  const before = score(heard.notes, r);
  const { level, hopFrames } = heard;
  const levels = ([from, to]: Span) => level.subarray(Math.floor(from / hopFrames), Math.ceil(to / hopFrames));
  const noiseDb = noiseLevel(levels(r.silence));
  const peaks = [...r.normal.picks, ...r.soft.picks].map((p) =>
    levels([p.frame, p.frame + 0.15 * r.sampleRate]).reduce((a, b) => Math.max(a, b), -120),
  );
  const { gateDb, tooQuiet } = gateFor(noiseDb, Math.min(...peaks), current.gateDb);

  let best = { ...current, gateDb };
  let after = await attempt(best);
  const improve = async (p: DetectorParams) => {
    const s = await attempt(p);
    if (cost(s) >= cost(after)) return;
    best = p;
    after = s;
  };
  // Before the pick threshold, which would otherwise go up to hide them (and soft picks with them).
  const mergeDoubles = async () => {
    if (after.double) for (const repeatMs of REPEAT_MS) if (repeatMs > best.repeatMs) await improve({ ...best, repeatMs });
  };
  await mergeDoubles();

  // Pick threshold and pitch strictness together. Each is judged with its neighbors, so
  // the choice isn't the last value before notes go missing; past the edge counts as worse.
  const grid = await Promise.all(
    ONSET_DB.map((onsetDb) =>
      Promise.all(
        YIN.map(async (yinThreshold) => {
          const p = { ...best, onsetDb, yinThreshold };
          return { p, s: await attempt(p) };
        }),
      ),
    ),
  );
  const steps = (p: DetectorParams) =>
    Math.abs(ONSET_DB.indexOf(p.onsetDb) - ONSET_DB.findIndex((v) => v >= defaults.onsetDb)) +
    Math.abs(YIN.indexOf(p.yinThreshold) - YIN.findIndex((v) => v >= defaults.yinThreshold));
  const ranked = grid
    .flatMap((row, i) =>
      row.map((c, j) => {
        const around = [grid[i - 1]?.[j], grid[i + 1]?.[j], row[j - 1], row[j + 1]];
        const near = around.reduce((a, x) => a + (x ? cost(x.s) : cost(c.s) + 1), 0) / around.length;
        return { ...c, near: cost(c.s) + near / 2, steps: steps(c.p) };
      }),
    )
    .sort((a, b) => a.near - b.near || a.steps - b.steps);
  // The user's own values stay unless others do better.
  if (cost(ranked[0].s) < cost(after)) ({ p: best, s: after } = ranked[0]);

  await mergeDoubles();
  if (best.repeatMs !== current.repeatMs) {
    // The other changes may have done it on their own.
    const p = { ...best, repeatMs: current.repeatMs };
    const s = await attempt(p);
    if (cost(s) <= cost(after)) [best, after] = [p, s];
  }
  if (after.octave && !best.subharmonicCheck) await improve({ ...best, subharmonicCheck: 1 });
  onProgress(1);

  const result = { before, clipped: heard.clipped, tooQuiet };
  if (cost(after) > cost(before)) return { ...result, changes: {}, after: before };
  const keys = Object.keys(best) as (keyof DetectorParams)[];
  return { ...result, after, changes: Object.fromEntries(keys.filter((k) => best[k] !== current[k]).map((k) => [k, best[k]])) };
}
