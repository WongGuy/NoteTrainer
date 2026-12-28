import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BOX,
  FRET_COUNT,
  STANDARD_TUNING,
  MAX_COPIES,
  FILL_TRIES,
  MIN_COPIES,
  PER_NOTE,
  boxPitchClasses,
  boxSize,
  latestPerSize,
  capForNoRepeats,
  cellForMidi,
  cellKey,
  fretsToShow,
  evenCounts,
  fitBox,
  pitchAt,
  pitchBlocks,
  repeatedPitches,
  isAllBox,
  shapeBox,
  shapeOf,
  shiftBox,
  spellings,
  labelNames,
  drillPitchClasses,
  toSpelling,
  cellTries,
  enharmonicNames,
  spelledCounts,
  spelledKey,
  statsBySpelling,
  stepToward,
  summarize,
  consistency,
  summarizeRound,
  validBox,
  weightedCounts,
  type CellStats,
  type FretBox,
  type FretTry,
} from '../shared/fretboard';
import { INSTRUMENTS } from '../shared/instruments';
import { boxShape, isFretboardConfig, isIntervalsConfig, DEFAULT_FRETBOARD, DEFAULT_INTERVALS, fretCount, roundLength, roundLimit } from '../shared/types';
import { arrangeNoRepeats, minRepeats } from '../web/src/lib/drill';

const box = (loString: number, hiString: number, loFret: number, hiFret: number): FretBox => ({ loString, hiString, loFret, hiFret });

describe('geometry', () => {
  it('numbers strings from the highest (1) to the lowest (6)', () => {
    expect(pitchAt(6, 0)).toBe(40); // E2
    expect(pitchAt(5, 5)).toBe(50); // A string, 5th fret = D3
    expect(pitchAt(1, 0)).toBe(64); // E4
    expect(pitchAt(2, 0)).toBe(59); // B3
  });

  it('finds the square that sounds a pitch', () => {
    expect(cellForMidi(DEFAULT_BOX, 45)).toEqual({ string: 6, fret: 5, midi: 45 }); // A2
    expect(cellForMidi(DEFAULT_BOX, 40)).toBeNull(); // open low E is outside frets 5-8
  });

  it('lists the pitch classes a box holds', () => {
    expect(boxPitchClasses(box(6, 6, 0, 3))).toEqual([4, 5, 6, 7]); // E F F# G
    expect(boxPitchClasses(DEFAULT_BOX)).toHaveLength(12);
  });
});

describe('frets to show', () => {
  const cells = (...frets: number[]) => Object.fromEntries(frets.map((f) => [cellKey(3, f), {}]));
  it('picks the fewest preset frets that reach the highest square with tries', () => {
    expect(fretsToShow(cells())).toBe(12);
    expect(fretsToShow(cells(0, 12))).toBe(12);
    expect(fretsToShow(cells(5, 13))).toBe(19);
    expect(fretsToShow(cells(20))).toBe(20);
    expect(fretsToShow(cells(23))).toBe(24);
  });
});

describe('box limits', () => {
  it('allows four frets across all six strings, not five', () => {
    expect(validBox(box(1, 6, 5, 8))).toBe(true);
    expect(validBox(box(1, 6, 5, 9))).toBe(false); // G string 9 = B string 5
  });

  it('allows five frets when the box leaves out the G-B pair', () => {
    expect(validBox(box(3, 6, 0, 4))).toBe(true); // E A D G
    expect(validBox(box(3, 6, 0, 5))).toBe(false); // E string 5 = A string 0
    expect(validBox(box(1, 2, 0, 4))).toBe(true); // B and high E
    expect(validBox(box(2, 3, 0, 4))).toBe(false); // G string 4 = open B
  });

  it('stays on the neck', () => {
    expect(validBox(box(0, 6, 5, 8))).toBe(false);
    expect(validBox(box(1, 7, 5, 8))).toBe(false);
    expect(validBox(box(1, 6, -1, 2))).toBe(false);
    expect(validBox(box(1, 6, 22, 25))).toBe(false);
    expect(validBox(box(3, 2, 5, 8))).toBe(false);
  });

  it('stops a resize at the largest valid box', () => {
    // Dragging the right edge of frets 5-8 (all strings) out to fret 12 stops at 8.
    expect(stepToward(DEFAULT_BOX, { ...DEFAULT_BOX, hiFret: 12 })).toEqual(DEFAULT_BOX);
    // On E-A-D-G it can reach a fifth fret.
    expect(stepToward(box(3, 6, 5, 8), box(3, 6, 5, 12))).toEqual(box(3, 6, 5, 9));
    // Growing a 5-fret E-A-D-G box upward stops before the B string.
    expect(stepToward(box(3, 6, 5, 9), box(1, 6, 5, 9))).toEqual(box(3, 6, 5, 9));
    // Shrinking always works.
    expect(stepToward(DEFAULT_BOX, box(2, 4, 6, 7))).toEqual(box(2, 4, 6, 7));
  });

  it('moves a box until it would leave the neck or repeat a pitch', () => {
    expect(shiftBox(DEFAULT_BOX, 0, 3)).toEqual(box(1, 6, 8, 11));
    expect(shiftBox(DEFAULT_BOX, 0, -10)).toEqual(box(1, 6, 0, 3));
    expect(shiftBox(DEFAULT_BOX, 0, 30)).toEqual(box(1, 6, 21, 24));
    // A 5-fret box on E-A-D-G can't slide up onto the B string.
    expect(shiftBox(box(3, 6, 5, 9), -1, 0)).toEqual(box(3, 6, 5, 9));
    expect(shiftBox(box(4, 6, 5, 9), -1, 0)).toEqual(box(3, 5, 5, 9));
  });

  it('finds squares that sound the same pitch', () => {
    expect(repeatedPitches(DEFAULT_BOX)).toEqual([]);
    // G string fret 9 and B string fret 5 are both E4.
    expect(repeatedPitches(box(2, 3, 5, 9))).toEqual([
      [
        { string: 2, fret: 5, midi: 64 },
        { string: 3, fret: 9, midi: 64 },
      ],
    ]);
  });

  it('explains which repeated pitch stopped a resize or move', () => {
    // Growing frets 5-8 to the right: fret 9 on the G string repeats the B string's fret 5.
    const [grow] = pitchBlocks(DEFAULT_BOX, { ...DEFAULT_BOX, hiFret: 12 }, false);
    expect(grow.added.map((c) => cellKey(c.string, c.fret))).toEqual(['1:9', '2:9', '3:9', '4:9', '5:9', '6:9']);
    expect(grow.repeats.map((g) => g.map((c) => cellKey(c.string, c.fret)))).toEqual([['2:5', '3:9']]);
    expect(pitchBlocks(DEFAULT_BOX, { ...DEFAULT_BOX, hiFret: 12, loFret: 4 }, false)).toHaveLength(2);
    // Moving a 5-fret E-A-D-G box up a string.
    const [move] = pitchBlocks(box(3, 6, 5, 9), box(2, 5, 5, 9), true);
    expect(move.added.map((c) => cellKey(c.string, c.fret))).toEqual(['2:5', '2:6', '2:7', '2:8', '2:9']);
    expect(move.repeats.map((g) => g.map((c) => cellKey(c.string, c.fret)))).toEqual([['2:5', '3:9']]);
    // The neck's edge isn't a repeated pitch, and nothing stopped a box that got where it was going.
    expect(pitchBlocks(box(1, 6, 21, 24), box(1, 6, 21, 26), false)).toEqual([]);
    expect(pitchBlocks(box(1, 6, 0, 3), box(1, 6, -2, 1), true)).toEqual([]);
    expect(pitchBlocks(DEFAULT_BOX, DEFAULT_BOX, false)).toEqual([]);
  });
});

describe('spellings', () => {
  it('names black keys by the chosen accidental', () => {
    expect(spellings(1, 'all')).toEqual(['C#', 'Db']);
    expect(spellings(1, 'sharp')).toEqual(['C#']);
    expect(spellings(1, 'flat')).toEqual(['Db']);
    expect(spellings(0, 'flat')).toEqual(['C']);
  });

  it('leaves black keys out of naturals, but still labels them', () => {
    expect(spellings(1, 'natural')).toEqual([]);
    expect(spellings(0, 'natural')).toEqual(['C']);
    expect(labelNames(1, 'natural')).toEqual(['C#', 'Db']);
    expect(labelNames(1, 'flat')).toEqual(['Db']);
  });

  it('drills only the notes the set asks', () => {
    // Frets 5-8: every pitch class.
    expect(drillPitchClasses(DEFAULT_BOX, 'all')).toHaveLength(12);
    expect(drillPitchClasses(DEFAULT_BOX, 'natural')).toEqual([0, 2, 4, 5, 7, 9, 11]);
    // Fret 11 on all six strings is all black keys.
    expect(drillPitchClasses(box(1, 6, 11, 11), 'natural')).toEqual([]);
    expect(drillPitchClasses(box(1, 6, 11, 11), 'sharp')).toHaveLength(5);
  });

  it("reads the old 'both' as 'all'", () => {
    expect(toSpelling('both')).toBe('all');
    expect(toSpelling('natural')).toBe('natural');
  });
});

const t = (at: number, ms: number, wrong = 0, interrupted = false, string = 6, fret = 5, name = 'A'): FretTry => ({
  string,
  fret,
  name,
  at,
  ms,
  wrong,
  interrupted,
});

describe('rolling stats', () => {
  it('averages the newest 30 tries, leaving paused ones out of the time', () => {
    const tries = [
      ...Array.from({ length: 10 }, (_, i) => t(i, 5000, 1)), // old and slow: dropped
      ...Array.from({ length: 29 }, (_, i) => t(100 + i, 1000)),
      t(200, 9000, 0, true),
    ];
    const s = summarize(tries);
    expect(s.n).toBe(30);
    expect(s.meanMs).toBe(1000);
    expect(s.errorRate).toBe(0);
  });

  it('counts tries with a wrong note first', () => {
    expect(summarize([t(1, 800, 2), t(2, 900), t(3, 700), t(4, 600)]).errorRate).toBe(0.25);
  });

  it('pools squares of the same note in the box', () => {
    // Frets 0-3 hold E on the open low E string and on the D string's 2nd fret.
    const b = box(4, 6, 0, 3);
    const tries = new Map([
      [spelledKey(6, 0, 'E'), [t(1, 1000, 0, false, 6, 0, 'E')]],
      [spelledKey(4, 2, 'E'), [t(2, 3000, 1, false, 4, 2, 'E')]],
    ]);
    const e = statsBySpelling(b, tries).get('E')!;
    expect(e).toEqual({ n: 2, meanMs: 2000, errorRate: 0.5 });
  });

  it('keeps the two names of a black key apart, and pools them for the square', () => {
    // String 5, fret 1 is A#2 / Bb2.
    expect(enharmonicNames(10)).toEqual(['A#', 'Bb']);
    expect(enharmonicNames(9)).toEqual(['A']);
    const tries = new Map([
      [spelledKey(5, 1, 'A#'), [t(1, 600, 0, false, 5, 1, 'A#'), t(2, 800, 0, false, 5, 1, 'A#')]],
      [spelledKey(5, 1, 'Bb'), [t(3, 2000, 1, false, 5, 1, 'Bb')]],
    ]);
    const byName = statsBySpelling(box(4, 6, 0, 3), tries);
    expect(byName.get('A#')).toEqual({ n: 2, meanMs: 700, errorRate: 0 });
    expect(byName.get('Bb')).toEqual({ n: 1, meanMs: 2000, errorRate: 1 });
    expect(summarize(cellTries(5, 1, tries))).toEqual({ n: 3, meanMs: 3400 / 3, errorRate: 1 / 3 });
  });
});

describe('bag weights', () => {
  const st = (meanMs: number | null, errorRate = 0, n = 10): CellStats => ({ n, meanMs, errorRate });

  it('starts with every note four times', () => {
    expect([...evenCounts([0, 2, 4]).values()]).toEqual([4, 4, 4]);
  });

  it('keeps an even bag when every note is equally good', () => {
    const pcs = [0, 2, 4, 5];
    const stats = new Map(pcs.map((pc) => [pc, st(1000)]));
    expect([...weightedCounts(pcs, stats).values()]).toEqual([4, 4, 4, 4]);
  });

  it('gives an even bag before any note has been tried', () => {
    expect([...weightedCounts([0, 2, 4, 5], new Map()).values()]).toEqual([4, 4, 4, 4]);
  });

  it('asks slow and missed notes more often', () => {
    const pcs = [0, 2, 4, 5, 7, 9];
    const stats = new Map(pcs.map((pc) => [pc, st(1000)]));
    stats.set(4, st(2500)); // slow
    stats.set(9, st(1000, 0.5)); // often wrong
    const c = weightedCounts(pcs, stats);
    expect(c.get(4)!).toBeGreaterThan(c.get(0)!);
    expect(c.get(9)!).toBeGreaterThan(c.get(0)!);
    for (const n of c.values()) {
      expect(n).toBeGreaterThanOrEqual(MIN_COPIES);
      expect(n).toBeLessThanOrEqual(MAX_COPIES);
    }
  });

  it('treats notes never tried as weak', () => {
    const pcs = [0, 2, 4];
    const c = weightedCounts(pcs, new Map([[0, st(1000)], [2, st(1000)]]));
    expect(c.get(4)!).toBeGreaterThan(c.get(0)!);
  });

  it('gives every note at least one copy', () => {
    const pcs = [0, 1, 2, 3, 4, 5, 6, 7];
    const stats = new Map(pcs.map((pc) => [pc, st(500)]));
    stats.set(7, st(20_000, 1));
    const c = weightedCounts(pcs, stats);
    expect(c.get(0)).toBe(MIN_COPIES);
    expect(c.get(7)).toBe(MAX_COPIES);
  });

  it('never lets one note take so much of the bag that it must repeat', () => {
    const rng = (() => {
      let s = 5;
      return () => ((s = (s * 1664525 + 1013904223) >>> 0), s / 2 ** 32);
    })();
    for (let trial = 0; trial < 2000; trial++) {
      const k = 2 + Math.floor(rng() * 5);
      const pcs = Array.from({ length: k }, (_, i) => i);
      const stats = new Map(pcs.map((pc) => [pc, st(200 + rng() * 20_000, rng() < 0.5 ? 0 : rng())]));
      if (rng() < 0.3) stats.delete(Math.floor(rng() * k)); // a note never tried
      const lastPc = rng() < 0.2 ? null : Math.floor(rng() * k);
      const c = weightedCounts(pcs, stats, PER_NOTE, lastPc);
      expect(minRepeats(c, lastPc)).toBe(0);
      for (const n of c.values()) {
        expect(n).toBeGreaterThanOrEqual(MIN_COPIES);
        expect(n).toBeLessThanOrEqual(MAX_COPIES);
      }
    }
  });

  it('lowers a lopsided bag, passing copies on while the weak note stays ahead', () => {
    expect([...capForNoRepeats(new Map([[0, 8], [1, 1], [2, 1]])).values()]).toEqual([5, 3, 2]);
    // Two notes: the weak one can't drop below the other, so the bag shrinks instead.
    expect([...capForNoRepeats(new Map([[0, 8], [1, 1]]), 0).values()]).toEqual([4, 4]);
    expect([...capForNoRepeats(new Map([[0, 8], [1, 1]])).values()]).toEqual([5, 4]);
    // Already fine, or a single note: unchanged.
    expect([...capForNoRepeats(new Map([[0, 4], [1, 4]]), 1).values()]).toEqual([4, 4]);
    expect([...capForNoRepeats(new Map([[0, 4]]), 0).values()]).toEqual([4]);
  });
});

describe('bag weights by name', () => {
  const st = (meanMs: number | null, errorRate = 0, n = FILL_TRIES): CellStats => ({ n, meanMs, errorRate });
  const names = ['C', 'C#', 'Db', 'D', 'A#', 'Bb'];
  const total = (c: Map<string, number>) => [...c.values()].reduce((a, b) => a + b, 0);

  it('gives a black key asked both ways the same share as a natural, split evenly when equal', () => {
    const c = spelledCounts(names, new Map(names.map((n) => [n, st(1000)])));
    expect(c.get('C')).toBe(4);
    expect(c.get('C#')! + c.get('Db')!).toBe(4);
    expect(c.get('C#')).toBe(2);
    expect(total(c)).toBe(16);
  });

  it('asks the slow name of a black key more often than the fast one', () => {
    const stats = new Map(names.map((n) => [n, st(1000)]));
    stats.set('Bb', st(3000));
    stats.set('A#', st(800));
    const c = spelledCounts(names, stats);
    expect(c.get('Bb')!).toBeGreaterThan(c.get('A#')!);
    expect(c.get('A#')!).toBeGreaterThanOrEqual(1);
  });

  it('never orders a bag that must repeat a pitch, whichever names it holds', () => {
    let seed = 11;
    const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let trial = 0; trial < 500; trial++) {
      const stats = new Map(names.map((n) => [n, st(200 + rng() * 20_000, rng() < 0.5 ? 0 : rng())]));
      const lastPc = rng() < 0.3 ? null : [0, 1, 2, 10][Math.floor(rng() * 4)];
      const c = spelledCounts(names, stats, PER_NOTE, lastPc, rng);
      const byPc = new Map<number, number>();
      for (const [n, k] of c) {
        const pc = { C: 0, 'C#': 1, Db: 1, D: 2, 'A#': 10, Bb: 10 }[n as 'C']!;
        byPc.set(pc, (byPc.get(pc) ?? 0) + k);
      }
      expect(minRepeats(byPc, lastPc)).toBe(0);
    }
  });

  it('works with one name per note (sharps or flats only)', () => {
    const c = spelledCounts(['C', 'Db', 'D'], new Map());
    expect([...c.values()]).toEqual([4, 4, 4]);
  });

  it('keeps a name still filling in at the average copies per name, even when it is fast', () => {
    const stats = new Map(names.map((n) => [n, st(1000)]));
    stats.set('Bb', st(500, 0, FILL_TRIES - 1)); // fast, but not filled in yet
    stats.set('A#', st(3000)); // slow
    const c = spelledCounts(names, stats);
    expect(c.get('Bb')).toBe(3); // 16 copies over 6 names, rounded
    expect(c.get('A#')!).toBeGreaterThan(c.get('Bb')!);
    // Filled in: back to its weight alone.
    stats.set('Bb', st(500));
    expect(spelledCounts(names, stats).get('Bb')).toBe(1);
  });

  it('fills in every name of a fresh box at about the same pace', () => {
    const all = ['C', 'C#', 'Db', 'D', 'D#', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'G#', 'Ab', 'A', 'A#', 'Bb', 'B'];
    const c = spelledCounts(all, new Map());
    for (const n of all) expect(c.get(n)!).toBeGreaterThanOrEqual(3); // 48 copies over 17 names, rounded
  });

  it('keeps one copy for a filled name next to one filling in', () => {
    const stats = new Map(names.map((n) => [n, st(1000)]));
    stats.set('C#', st(400));
    stats.set('Db', st(400, 0, 0));
    const c = spelledCounts(names, stats);
    expect(c.get('Db')!).toBeGreaterThanOrEqual(3);
    expect(c.get('C#')!).toBeGreaterThanOrEqual(1);
  });

  it('never orders a bag that must repeat a pitch while names are filling in', () => {
    let seed = 7;
    const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const pcOf = { C: 0, 'C#': 1, Db: 1, D: 2, 'A#': 10, Bb: 10 } as Record<string, number>;
    for (let trial = 0; trial < 500; trial++) {
      const stats = new Map(
        names.map((n) => [n, st(200 + rng() * 20_000, rng() < 0.5 ? 0 : rng(), Math.floor(rng() * 2 * FILL_TRIES))]),
      );
      const lastPc = rng() < 0.3 ? null : [0, 1, 2, 10][Math.floor(rng() * 4)];
      const c = spelledCounts(names, stats, PER_NOTE, lastPc, rng);
      const byPc = new Map<number, number>();
      for (const [n, k] of c) byPc.set(pcOf[n], (byPc.get(pcOf[n]) ?? 0) + k);
      expect(minRepeats(byPc, lastPc)).toBe(0);
      for (const [n, k] of c) if (stats.get(n)!.n < FILL_TRIES) expect(k).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('round summary', () => {
  const ok = (t: number, name: string, ms: number, interrupted = false) => ({ t, name, midi: 60, ok: true, ms, interrupted });
  const miss = (t: number, name: string, midi: number) => ({ t, name, midi, ok: false });

  it('counts right, wrong and outside-the-box notes', () => {
    const s = summarizeRound(
      [
        ok(800, 'C', 800),
        miss(1500, 'Bb', 59), // B: wrong note
        miss(1700, 'Bb', 58), // Bb, outside the box
        ok(2000, 'Bb', 1200),
        ok(4000, 'A#', 2000),
        ok(9000, 'A', 9000, true), // paused: not timed
      ],
      10_000,
    );
    expect(s).toMatchObject({ right: 4, wrong: 1, outside: 1, medianMs: 1200 });
    expect(s.accuracy).toBeCloseTo(4 / 6);
    expect(s.perMinute).toBeCloseTo(24);
    expect(s.history.map((h) => [h.name, h.misses.length])).toEqual([
      ['C', 0],
      ['Bb', 2],
      ['A#', 0],
      ['A', 0],
    ]);
    expect(s.history[1].misses).toEqual([
      { midi: 59, outside: false },
      { midi: 58, outside: true },
    ]);
  });

  it('charts speed per second and wrong notes per sample', () => {
    const s = summarizeRound([ok(500, 'C', 500), miss(1200, 'D', 61), ok(1500, 'D', 1000), ok(3100, 'E', 1600)], 4000);
    expect(s.chart.map((p) => p.t)).toEqual([1, 2, 3, 4]);
    expect(s.chart.map((p) => p.wrong)).toEqual([0, 1, 0, 0]);
    expect(s.chart[1].avg).toBeCloseTo(60); // 2 notes in 2 s
    expect(s.chart[3].avg).toBeCloseTo(45); // 3 notes in 4 s
    expect(s.window).toBe(5);
  });

  it('charts each run of misses whole, in the sample where it ended', () => {
    const s = summarizeRound(
      [
        miss(200, 'C', 61),
        miss(400, 'C', 62),
        ok(600, 'C', 600),
        miss(800, 'D', 61), // run of 3 that crosses into the next sample
        miss(1300, 'D', 63),
        miss(1400, 'D', 64),
        ok(1600, 'D', 1000),
        miss(1700, 'E', 61), // two runs ending in the same sample add up
        ok(1800, 'E', 200),
        miss(2500, 'F', 62), // run still open when the session ends
      ],
      3000,
    );
    expect(s.chart.map((p) => p.wrong)).toEqual([2, 4, 1]);
    expect(s.chart.reduce((n, p) => n + p.wrong, 0)).toBe(s.wrong + s.outside);
  });

  it('gives a steady recent rate for a steady pace, early and late', () => {
    const events = Array.from({ length: 30 }, (_, i) => ok(500 + i * 1000, 'C', 1000));
    const s = summarizeRound(events, 30_000);
    for (const t of [3, 15, 30]) {
      expect(s.chart[t - 1].recent).toBeGreaterThan(54);
      expect(s.chart[t - 1].recent).toBeLessThan(66);
    }
  });

  it('samples long rounds every few seconds and keeps late notes in the last sample', () => {
    const s = summarizeRound([ok(300_100, 'C', 900)], 300_000);
    expect(s.chart).toHaveLength(100); // 300 s at 3 s a sample
    expect(s.chart[1].t - s.chart[0].t).toBe(3);
    expect(s.chart.at(-1)!.t).toBe(300);
    expect(s.chart.at(-1)!.avg).toBeCloseTo(0.2);
  });

  it('lists the note still waiting at the end when it had wrong notes', () => {
    const s = summarizeRound([ok(500, 'C', 500), miss(900, 'G', 62)], 1000);
    expect(s.history.at(-1)).toEqual({ name: 'G', done: false, misses: [{ midi: 62, outside: false }] });
  });

  it('rates consistency from the spread of answer times', () => {
    expect(consistency([800, 800, 800])).toBe(100);
    expect(consistency([500])).toBeNull();
    expect(consistency([500, 1500])!).toBeLessThan(consistency([900, 1100])!);
  });

  it('handles an empty round', () => {
    expect(summarizeRound([], 0)).toMatchObject({
      right: 0,
      wrong: 0,
      outside: 0,
      accuracy: null,
      perMinute: null,
      medianMs: null,
      consistency: null,
      chart: [],
      history: [],
    });
  });
});

describe('settings', () => {
  it('validates the fretboard settings', () => {
    expect(isFretboardConfig(DEFAULT_FRETBOARD)).toBe(true);
    expect(isFretboardConfig({ ...DEFAULT_FRETBOARD, box: box(1, 6, 5, 9) })).toBe(false);
    for (const spelling of ['natural', 'flat', 'sharp', 'all', 'both']) {
      expect(isFretboardConfig({ ...DEFAULT_FRETBOARD, spelling })).toBe(true);
    }
    expect(isFretboardConfig({ ...DEFAULT_FRETBOARD, spelling: 'double' })).toBe(false);
    expect(isFretboardConfig({ ...DEFAULT_FRETBOARD, colorBy: 'time' })).toBe(false);
    expect(isFretboardConfig({ ...DEFAULT_FRETBOARD, splitSpellings: true })).toBe(true);
    expect(isFretboardConfig({ ...DEFAULT_FRETBOARD, splitSpellings: 'yes' })).toBe(false);
    expect(isFretboardConfig(null)).toBe(false);
  });

  it('starts on 12x1 along the low E, and reads a missing shape from the box size', () => {
    expect(DEFAULT_FRETBOARD.box).toEqual(box(6, 6, 0, 11));
    expect(boxShape(DEFAULT_FRETBOARD)).toBe('12x1');
    expect(boxShape({ ...DEFAULT_FRETBOARD, shape: undefined, box: box(4, 6, 5, 8) })).toBe('4x3');
    expect(boxShape({ ...DEFAULT_FRETBOARD, shape: undefined, box: DEFAULT_BOX })).toBe('custom');
    expect(boxShape({ ...DEFAULT_FRETBOARD, shape: 'custom' })).toBe('custom');
    expect(isFretboardConfig({ ...DEFAULT_FRETBOARD, shape: '5x5' })).toBe(false);
    expect(isFretboardConfig({ ...DEFAULT_FRETBOARD, customBox: DEFAULT_BOX })).toBe(true);
    expect(isFretboardConfig({ ...DEFAULT_FRETBOARD, customBox: box(1, 6, 5, 9) })).toBe(false);
  });

  it('resizes to a preset from the corner at the lowest string and fret, kept on the neck', () => {
    expect(shapeOf(box(3, 3, 2, 13))).toBe('12x1');
    expect(shapeBox(DEFAULT_BOX, '4x3')).toEqual(box(4, 6, 5, 8));
    expect(shapeBox(DEFAULT_BOX, '12x1')).toEqual(box(6, 6, 5, 16));
    expect(shapeBox(box(1, 1, 20, 24), '12x1', STANDARD_TUNING, 22)).toEqual(box(1, 1, 11, 22));
    expect(shapeBox(box(1, 2, 0, 11), '4x3')).toEqual(box(1, 3, 0, 3));
    // Every 4x3 spot in standard tuning holds no pitch twice, nor does 12x1 on a 12-fret neck.
    for (let s = 1; s <= 4; s++) for (let f = 0; f <= 21; f++) expect(shapeBox(box(s, s + 2, f, f), '4x3')).toEqual(box(s, s + 2, f, f + 3));
    expect(shapeBox(box(6, 6, 5, 5), '12x1', STANDARD_TUNING, 12)).toEqual(box(6, 6, 1, 12));
  });

  it('lets only the All box repeat a pitch: 12 frets across every string, which slides along the neck', () => {
    const all = shapeBox(box(6, 6, 5, 16), 'all')!;
    expect(all).toEqual(box(1, 6, 5, 16));
    expect(isAllBox(all)).toBe(true);
    expect(validBox(all)).toBe(true);
    expect(isFretboardConfig({ ...DEFAULT_FRETBOARD, shape: 'all', box: all })).toBe(true);
    expect(validBox(box(1, 6, 5, 15))).toBe(false);
    expect(validBox(box(1, 5, 5, 16))).toBe(false);
    expect(validBox(box(1, 6, 13, 24), STANDARD_TUNING, 22)).toBe(false);
    expect(shiftBox(all, 1, 20, STANDARD_TUNING, 22)).toEqual(box(1, 6, 11, 22));
    expect(shapeBox(all, '12x1')).toEqual(box(6, 6, 5, 16));
    const bass = INSTRUMENTS.bass.tuning;
    expect(shapeBox(box(4, 4, 0, 11), 'all', bass)).toEqual(box(1, 4, 0, 11));
    expect(validBox(box(1, 4, 0, 11), bass)).toBe(true);
    expect(validBox(box(1, 4, 0, 11))).toBe(false); // the guitar's top four strings
  });

  it('keeps the newest tries of each box size', () => {
    expect(boxSize(DEFAULT_BOX)).toBe('4x6');
    const t = (at: number, size?: string): FretTry => ({ string: 6, fret: 5, name: 'A', at, ms: 900, interrupted: false, wrong: 0, size });
    const many = [...Array.from({ length: 40 }, (_, i) => t(i, '12x1')), t(100, '4x3'), t(101)];
    const kept = latestPerSize(many);
    expect(kept).toHaveLength(32);
    expect(kept.filter((x) => x.size === '12x1').map((x) => x.at).at(-1)).toBe(10);  });

  it('takes a round length, and reads a missing one as one minute', () => {
    for (const length of [1, 3, 5] as const) {
      expect(isFretboardConfig({ ...DEFAULT_FRETBOARD, length })).toBe(true);
      expect(roundLength({ ...DEFAULT_FRETBOARD, length })).toBe(length);
    }
    expect(isFretboardConfig({ ...DEFAULT_FRETBOARD, length: 2 })).toBe(false);
    expect(isFretboardConfig({ ...DEFAULT_FRETBOARD, length: '1' })).toBe(false);
    expect(roundLength(DEFAULT_FRETBOARD)).toBe(1);
  });

  it('ends by time, notes or never, and reads a missing note count as 30 and an old one as its new count', () => {
    expect(roundLimit(DEFAULT_FRETBOARD)).toEqual({ goal: 'time', length: 1 });
    expect(roundLimit({ ...DEFAULT_FRETBOARD, goal: 'notes' })).toEqual({ goal: 'notes', length: 30 });
    expect(roundLimit({ ...DEFAULT_FRETBOARD, goal: 'notes', notes: 60, length: 5 })).toEqual({ goal: 'notes', length: 60 });
    // Saved before 30 / 60 / 120: 25 / 50 / 100 read as the count in their place.
    expect(roundLimit({ ...DEFAULT_FRETBOARD, goal: 'notes', notes: 100 as never })).toEqual({ goal: 'notes', length: 120 });
    expect(isFretboardConfig({ ...DEFAULT_FRETBOARD, notes: 25 })).toBe(true);
    expect(roundLimit({ ...DEFAULT_FRETBOARD, goal: 'time', notes: 120, length: 5 })).toEqual({ goal: 'time', length: 5 });
    expect(roundLimit({ ...DEFAULT_FRETBOARD, goal: 'endless', length: 5 })).toEqual({ goal: 'endless' });
    // Saved before Endless was a goal: an endless length means endless, and picking Time again starts at one minute.
    expect(isFretboardConfig({ ...DEFAULT_FRETBOARD, length: 'endless' })).toBe(true);
    expect(roundLimit({ ...DEFAULT_FRETBOARD, length: 'endless' })).toEqual({ goal: 'endless' });
    expect(roundLimit({ ...DEFAULT_FRETBOARD, length: 'endless', goal: 'time' })).toEqual({ goal: 'time', length: 1 });
    expect(isFretboardConfig({ ...DEFAULT_FRETBOARD, notes: 'endless' })).toBe(false);
    expect(isFretboardConfig({ ...DEFAULT_FRETBOARD, goal: 'notes', notes: 60 })).toBe(true);
    expect(isFretboardConfig({ ...DEFAULT_FRETBOARD, goal: 'count' })).toBe(false);
    // Learn is only for intervals.
    expect(isFretboardConfig({ ...DEFAULT_FRETBOARD, goal: 'learn' })).toBe(false);
    expect(isIntervalsConfig({ ...DEFAULT_INTERVALS, goal: 'learn' })).toBe(true);
    expect(roundLimit({ goal: 'learn', length: 5, notes: 60 })).toEqual({ goal: 'learn' });
    expect(isFretboardConfig({ ...DEFAULT_FRETBOARD, notes: 40 })).toBe(false);
  });

  it('takes a fret count of 12, 19, 20, 21, 22 or 24, and reads a missing one as 22', () => {
    expect(fretCount(DEFAULT_FRETBOARD)).toBe(22);
    for (const frets of [12, 19, 20, 21, 22, 24]) {
      expect(isFretboardConfig({ ...DEFAULT_FRETBOARD, frets })).toBe(true);
      expect(fretCount({ ...DEFAULT_FRETBOARD, frets })).toBe(frets);
    }
    for (const frets of [11, 15, 18, 23, 25, 21.5, '22']) expect(isFretboardConfig({ ...DEFAULT_FRETBOARD, frets })).toBe(false);
  });

  it('slides the box back onto a shorter neck, keeping its size and no repeats', () => {
    const b = box(1, 6, 20, 23);
    expect(fitBox(b, 24)).toBe(b);
    const fitted = fitBox(b, 22);
    expect(fitted).toEqual(box(1, 6, 19, 22));
    expect(validBox(fitted, undefined, 22)).toBe(true);
    expect(shiftBox(fitted, 0, 3, undefined, 22)).toEqual(fitted); // already at the last fret shown
  });
});

describe('even bag', () => {
  // An even bag (what any session draws with no history yet) holds every note
  // PER_NOTE times: the no-repeat cap never trims it, whatever note came just
  // before it, so any stretch of whole even bags is perfectly balanced.
  it('keeps every note at PER_NOTE copies, bag after bag', () => {
    let seed = 7;
    const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const pcs of [[0, 5], [0, 2, 4], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]]) {
      let last: number | null = null;
      const seen = new Map<number, number>();
      for (let bag = 0; bag < 20; bag++) {
        const counts = capForNoRepeats(evenCounts(pcs), last);
        expect([...counts.values()].every((n) => n === PER_NOTE)).toBe(true);
        const items = [...counts].flatMap(([pc, n]) => Array<number>(n).fill(pc));
        const order: number[] = arrangeNoRepeats(items, (x) => x, last, rng);
        for (let i = 0; i < order.length; i++) {
          expect(order[i]).not.toBe(i ? order[i - 1] : last);
          seen.set(order[i], (seen.get(order[i]) ?? 0) + 1);
        }
        last = order[order.length - 1];
      }
      expect([...seen.values()]).toEqual(pcs.map(() => 20 * PER_NOTE));
    }
  });
});
