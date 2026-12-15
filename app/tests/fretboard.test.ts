import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BOX,
  FRET_COUNT,
  MAX_COPIES,
  MIN_COPIES,
  boxPitchClasses,
  cellForMidi,
  cellKey,
  evenCounts,
  pitchAt,
  shiftBox,
  spellings,
  statsByPitchClass,
  stepToward,
  summarize,
  summarizeRound,
  validBox,
  weightedCounts,
  type CellStats,
  type FretBox,
  type FretTry,
} from '../shared/fretboard';
import { isFretboardConfig, DEFAULT_FRETBOARD } from '../shared/types';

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
});

describe('spellings', () => {
  it('names black keys by the chosen accidental', () => {
    expect(spellings(1, 'both')).toEqual(['C#', 'Db']);
    expect(spellings(1, 'sharp')).toEqual(['C#']);
    expect(spellings(1, 'flat')).toEqual(['Db']);
    expect(spellings(0, 'flat')).toEqual(['C']);
  });
});

const t = (at: number, ms: number, wrong = 0, interrupted = false, string = 6, fret = 5): FretTry => ({
  string,
  fret,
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
    const byCell = new Map([
      [cellKey(6, 0), [t(1, 1000, 0, false, 6, 0)]],
      [cellKey(4, 2), [t(2, 3000, 1, false, 4, 2)]],
    ]);
    const e = statsByPitchClass(b, byCell).get(4)!;
    expect(e).toEqual({ n: 2, meanMs: 2000, errorRate: 0.5 });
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
    const pcs = [0, 1, 2, 3];
    const stats = new Map(pcs.map((pc) => [pc, st(500)]));
    stats.set(3, st(20_000, 1));
    const c = weightedCounts(pcs, stats);
    expect(c.get(0)).toBe(MIN_COPIES);
    expect(c.get(3)).toBe(MAX_COPIES);
  });
});

describe('round summary', () => {
  it('counts answers, wrong notes and the slowest notes', () => {
    const s = summarizeRound(
      [
        { targetPc: 0, responseMs: 800, interrupted: false },
        { targetPc: 0, responseMs: 1200, interrupted: false },
        { targetPc: 4, responseMs: 2000, interrupted: false },
        { targetPc: 7, responseMs: 600, interrupted: false },
        { targetPc: 9, responseMs: 9000, interrupted: true }, // paused: not timed
      ],
      2,
      false,
    );
    expect(s).toMatchObject({ answered: 5, wrong: 2, medianMs: 1000, weighted: false });
    expect(s.accuracy).toBeCloseTo(5 / 7);
    expect(s.slowest).toEqual([
      { pc: 4, ms: 2000 },
      { pc: 0, ms: 1000 },
      { pc: 7, ms: 600 },
    ]);
  });

  it('handles an empty round', () => {
    expect(summarizeRound([], 0, true)).toEqual({ answered: 0, wrong: 0, accuracy: null, medianMs: null, slowest: [], weighted: true });
  });
});

describe('settings', () => {
  it('validates the fretboard settings', () => {
    expect(isFretboardConfig(DEFAULT_FRETBOARD)).toBe(true);
    expect(isFretboardConfig({ ...DEFAULT_FRETBOARD, box: box(1, 6, 5, 9) })).toBe(false);
    expect(isFretboardConfig({ ...DEFAULT_FRETBOARD, spelling: 'natural' })).toBe(false);
    expect(isFretboardConfig({ ...DEFAULT_FRETBOARD, colorBy: 'time' })).toBe(false);
    expect(isFretboardConfig(null)).toBe(false);
  });
});
