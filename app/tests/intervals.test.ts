import { describe, expect, it } from 'vitest';
import {
  DRILL_INTERVALS,
  INTERVAL_PRESETS,
  REACH,
  ROOT_FRETS,
  SHAPES,
  answers,
  drawPrompt,
  fourthsFret,
  intervalCounts,
  intervalGroup,
  latestPerInterval,
  simplestRoot,
  statsByInterval,
  validPlace,
  type IntervalTry,
  type Prompt,
} from '../shared/intervals';
import { MAX_COPIES, PER_NOTE, STANDARD_TUNING, pitchAt, summarizeRound, type CellStats } from '../shared/fretboard';
import { BASS_TUNING } from '../shared/instruments';
import { DEFAULT_INTERVALS, askedFrets, askedRoots, isIntervalsConfig, type IntervalsConfig } from '../shared/types';
import { ROOTS, interval, isInterval, mod12, pitchClass } from '../shared/theory';

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
const stats = (meanMs: number, errorRate = 0, n = 30): CellStats => ({ n, meanMs, errorRate });
const byGroup = (counts: Map<string, number>) => {
  const out = new Map<number, number>();
  for (const [name, n] of counts) out.set(intervalGroup(name), (out.get(intervalGroup(name)) ?? 0) + n);
  return out;
};

describe('shapes', () => {
  it('sound their interval, above the root or below it', () => {
    expect(Object.keys(SHAPES).sort()).toEqual([...DRILL_INTERVALS].sort());
    for (const [name, shapes] of Object.entries(SHAPES)) {
      expect(isInterval(name)).toBe(true);
      for (const [strings, frets] of shapes) {
        expect(mod12(5 * strings + frets), `${name}: ${strings}, ${frets}`).toBe(mod12(interval(name).semitones));
        expect(Math.abs(frets)).toBeLessThanOrEqual(REACH);
      }
    }
  });

  it('land where the diagrams show them', () => {
    // A 3 from D string, fret 7: same string 11, G 6, A 4, low E 9.
    expect(answers('3', { string: 4, fret: 7 }, STANDARD_TUNING).map((a) => [a.string, a.fret])).toEqual([[4, 11], [3, 6], [5, 4], [6, 9]]);
    expect(answers('9', { string: 4, fret: 7 }, STANDARD_TUNING)).toEqual(answers('2', { string: 4, fret: 7 }, STANDARD_TUNING));
  });

  it('know the fret they would be at with every string a fourth apart', () => {
    for (const tuning of [STANDARD_TUNING, BASS_TUNING])
      for (const name of DRILL_INTERVALS)
        for (let string = 1; string <= tuning.length; string++)
          for (const fret of ROOT_FRETS) {
            const from = { string, fret, midi: pitchAt(string, fret, tuning) };
            for (const answer of answers(name, from, tuning)) {
              // Guitar's B is string 2 and G string 3: up across them the answer moves up a fret, down across them down one.
              const guitar = tuning === STANDARD_TUNING;
              const off = guitar && string >= 3 && answer.string <= 2 ? 1 : guitar && string <= 2 && answer.string >= 3 ? -1 : 0;
              expect(answer.fret - fourthsFret({ from, answer })).toBe(off);
            }
          }
  });

  it('move over a fret between the G and B strings, and stay within reach', () => {
    expect(answers('3', { string: 3, fret: 5 }, STANDARD_TUNING)).toContainEqual({ string: 2, fret: 5, midi: 64 });
    // The 6 a string up and four frets over would be five over here.
    expect(answers('6', { string: 3, fret: 5 }, STANDARD_TUNING).map((a) => a.string)).not.toContain(2);
    for (const tuning of [STANDARD_TUNING, BASS_TUNING])
      for (const name of DRILL_INTERVALS)
        for (let string = 1; string <= tuning.length; string++)
          for (const fret of ROOT_FRETS) {
            const from = pitchAt(string, fret, tuning);
            const list = answers(name, { string, fret }, tuning);
            // One answer per string at most, so the prompt is never ambiguous.
            expect(new Set(list.map((a) => a.string)).size).toBe(list.length);
            for (const a of list) {
              expect(a.midi).toBe(pitchAt(a.string, a.fret, tuning));
              expect(mod12(a.midi - from)).toBe(intervalGroup(name));
              expect(Math.abs(a.fret - fret)).toBeLessThanOrEqual(REACH);
              expect(a.fret).toBeGreaterThanOrEqual(0);
            }
          }
  });
});

describe('presets', () => {
  it('hold what was asked for', () => {
    expect([...INTERVAL_PRESETS.foundational].sort()).toEqual(['3', '5', '7', 'b3', 'b5', 'b7'].sort());
    expect([...INTERVAL_PRESETS.core].sort()).toEqual(['3', '5', '7', 'b3', 'b5', 'b7', '2', '9', '4', '11', '6', '13'].sort());
    expect(INTERVAL_PRESETS.all).toHaveLength(21);
  });
});

describe('drawPrompt', () => {
  it('finds a place for every interval, whatever fret or note is chosen', () => {
    const rng = seeded(1);
    for (const tuning of [STANDARD_TUNING, BASS_TUNING])
      for (const name of DRILL_INTERVALS) {
        for (const fret of ROOT_FRETS) {
          const p = drawPrompt(name, { by: 'fret', frets: [fret] }, tuning, null, rng);
          expect(p.from.fret).toBe(fret);
          expect(validPlace(p.root, name, p.from, p.answer, tuning)).toBe(true);
        }
        for (const root of ROOTS) {
          const p = drawPrompt(name, { by: 'note', roots: [root] }, tuning, null, rng);
          expect(p.root).toBe(root);
          expect(mod12(p.from.midi)).toBe(pitchClass(root));
          expect(validPlace(p.root, name, p.from, p.answer, tuning)).toBe(true);
        }
      }
  });

  it('never asks from the same square twice in a row, nor for the same pitch', () => {
    const rng = seeded(2);
    let last: Prompt | null = null;
    for (let i = 0; i < 500; i++) {
      const p = drawPrompt('3', { by: 'fret', frets: [5] }, STANDARD_TUNING, last, rng);
      if (last) {
        expect(p.from).not.toEqual(last.from);
        expect(p.answer.midi).not.toBe(last.answer.midi);
      }
      last = p;
    }
  });

  it('asks from every fret in a range, and no other', () => {
    const rng = seeded(4);
    const seen = new Set<number>();
    let last: Prompt | null = null;
    for (let i = 0; i < 500; i++) {
      last = drawPrompt('5', { by: 'fret', frets: askedFrets({ ...DEFAULT_INTERVALS, fretPick: 'random', fretRange: [3, 7] }) }, STANDARD_TUNING, last, rng);
      seen.add(last.from.fret);
    }
    expect([...seen].sort()).toEqual([3, 4, 5, 6, 7]);
  });

  it('asks a note chosen under two names as often as any other', () => {
    const rng = seeded(3);
    const seen: Record<string, number> = {};
    let last: Prompt | null = null;
    for (let i = 0; i < 6000; i++) {
      last = drawPrompt('5', { by: 'note', roots: ['C', 'C#', 'Db', 'E'] }, STANDARD_TUNING, last, rng);
      seen[last.root] = (seen[last.root] ?? 0) + 1;
    }
    for (const n of [seen.C, seen['C#'] + seen.Db, seen.E]) expect(Math.abs(n - 2000)).toBeLessThan(150);
  });

  it('names a root asked by fret so the answer spells simply', () => {
    expect(simplestRoot(61, '3')).toBe('Db'); // F, not E#
    expect(simplestRoot(61, 'b3')).toBe('C#'); // E, not Fb
    expect(simplestRoot(60, '3')).toBe('C');
  });
});

describe('the root choices', () => {
  const cfg = (patch: Partial<IntervalsConfig>): IntervalsConfig => ({ ...DEFAULT_INTERVALS, ...patch });

  it('are one fret or a range, all frets when none was saved', () => {
    expect(askedFrets(cfg({ fretPick: 'fixed', fret: 5, fretRange: [1, 3] }))).toEqual([5]);
    expect(askedFrets(cfg({ fretPick: 'random' }))).toEqual(ROOT_FRETS);
    expect(askedFrets(cfg({ fretPick: 'random', fretRange: [2, 4] }))).toEqual([2, 3, 4]);
  });

  it('are one note or several, several when neither was saved', () => {
    expect(askedRoots(cfg({ roots: ['C', 'E'] }))).toEqual(['C', 'E']);
    expect(askedRoots(cfg({ roots: ['D', 'E'], notePick: 'one' }))).toEqual(['D']);
    expect(askedRoots(cfg({ roots: ['D', 'E'], notePick: 'one', root: 'Bb' }))).toEqual(['Bb']);
  });

  it('are checked before they are saved', () => {
    expect(isIntervalsConfig(cfg({ fretRange: [3, 3], notePick: 'one', root: 'Bb' }))).toBe(true);
    for (const bad of [{ fretRange: [7, 3] }, { fretRange: [0, 5] }, { fretRange: [5] }, { notePick: 'two' }, { root: 'H' }])
      expect(isIntervalsConfig({ ...DEFAULT_INTERVALS, ...bad }), JSON.stringify(bad)).toBe(false);
  });
});

describe('the bag', () => {
  it('starts even across groups: intervals that sound the same share one slot', () => {
    for (let seed = 1; seed < 50; seed++) {
      const groups = byGroup(intervalCounts(DRILL_INTERVALS, new Map(), null, seeded(seed)));
      expect(groups.size).toBe(11);
      for (const n of groups.values()) expect(n).toBe(PER_NOTE);
    }
  });

  it('spreads a group over its names', () => {
    const total: Record<string, number> = {};
    for (let seed = 1; seed <= 600; seed++)
      for (const [name, n] of intervalCounts(['3', 'b3', '#2', '#9'], new Map(), null, seeded(seed * 7919))) total[name] = (total[name] ?? 0) + n;
    for (const name of ['b3', '#2', '#9']) expect(Math.abs(total[name] / total['3'] - 1 / 3)).toBeLessThan(0.05);
  });

  it('asks slow and missed intervals more', () => {
    const known = new Map([['3', stats(1000)], ['5', stats(3000)], ['7', stats(1000, 0.5)], ['b7', stats(1000)]]);
    const c = intervalCounts(['3', '5', '7', 'b7'], known, null, seeded(1));
    expect(c.get('5')!).toBeGreaterThan(c.get('3')!);
    expect(c.get('7')!).toBeGreaterThan(c.get('3')!);
    expect(c.get('3')!).toBeGreaterThanOrEqual(1);
    for (const n of c.values()) expect(n).toBeLessThanOrEqual(MAX_COPIES);
    // 4 and 11 are the same place under two names, each with its own stats.
    const own = intervalCounts(['3', '4', '11'], new Map([['3', stats(1000)], ['4', stats(700)], ['11', stats(4000)]]), null, seeded(1));
    expect(own.get('11')!).toBeGreaterThan(own.get('4')!);
  });

  it('keeps the newest tries of each interval', () => {
    const t = (name: string, at: number, ms = 1000): IntervalTry => ({ interval: name, at, ms, interrupted: false, wrong: 0 });
    const list = [...Array.from({ length: 40 }, (_, i) => t('3', i, i < 10 ? 9000 : 1000)), t('5', 1)];
    expect(latestPerInterval(list)).toHaveLength(31);
    expect(statsByInterval(list).get('3')).toEqual({ n: 30, meanMs: 1000, errorRate: 0 });
  });
});

describe('round results', () => {
  it('count the right note in the wrong octave apart', () => {
    const r = summarizeRound(
      [
        { t: 500, name: '3', midi: 40, ok: false, outside: true },
        { t: 700, name: '3', midi: 41, ok: false, outside: false },
        { t: 1000, name: '3', midi: 52, ok: true, ms: 1000 },
      ],
      2000,
    );
    expect([r.right, r.wrong, r.outside]).toEqual([1, 1, 1]);
    expect(r.history[0].misses.map((m) => m.outside)).toEqual([true, false]);
  });
});
