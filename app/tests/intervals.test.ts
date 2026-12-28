import { describe, expect, it } from 'vitest';
import {
  DRILL_INTERVALS,
  INTERVAL_PRESETS,
  REACH,
  ROOT_FRETS,
  SHAPES,
  answers,
  askable,
  drawPrompt,
  fourthsFret,
  intervalGroup,
  intervalShape,
  latestPerAsk,
  perShape,
  shapeBag,
  shapeGroup,
  shapeKey,
  simplestRoot,
  validPlace,
  type Ask,
  type Prompt,
  type RootChoice,
  type ShapeTry,
} from '../shared/intervals';
import { MAX_COPIES, STANDARD_TUNING, pitchAt, summarizeRound } from '../shared/fretboard';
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
const ANYWHERE: RootChoice = { by: 'fret', frets: ROOT_FRETS };
const tally = <K>(keys: K[]) => keys.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<K, number>());
/** 30 tries of each shape, as slow and as often missed as `how` says. */
const history = (asks: Ask[], how: (a: Ask) => { ms?: number; missed?: number }): ShapeTry[] =>
  asks.flatMap((a) => {
    const { ms = 1000, missed = 0 } = how(a);
    return Array.from({ length: 30 }, (_, i) => ({ interval: a.interval, strings: a.shape[0], frets: a.shape[1], at: i, ms, interrupted: false, wrong: i < missed ? 1 : 0 }));
  });
const keyOf = (a: Ask) => shapeKey(...a.shape);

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
    // Its octaves, and the b9 and 7 a fret past them.
    expect(answers('8', { string: 4, fret: 7 }, STANDARD_TUNING).map((a) => [a.string, a.fret, a.midi - 57])).toEqual([[2, 10, 12], [6, 5, -12]]);
    expect(answers('b9', { string: 5, fret: 7 }, STANDARD_TUNING)).toContainEqual({ string: 3, fret: 10, midi: 52 + 13 });
    expect(answers('7', { string: 4, fret: 7 }, STANDARD_TUNING)).toContainEqual({ string: 6, fret: 4, midi: 57 - 13 });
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
              expect(Math.abs(a.fret - fret)).toBeLessThanOrEqual(Math.abs(a.string - string) === 2 ? 3 : REACH);
              expect(a.fret).toBeGreaterThanOrEqual(0);
            }
          }
  });
});

describe('two strings away', () => {
  /** The root strings an interval can be asked from, `strings` toward the high side, at fret 7. */
  const rootStrings = (name: string, strings: number, tuning: readonly number[]) =>
    tuning.map((_, i) => i + 1).filter((string) => answers(name, { string, fret: 7 }, tuning).some((a) => a.string === string - strings));

  it('leaves out the 7 below and the b2 above across the G-B pair, four frets off there', () => {
    expect(rootStrings('7', -2, STANDARD_TUNING)).toEqual([3, 4]); // not from high E or B
    for (const name of ['b2', 'b9']) expect(rootStrings(name, 2, STANDARD_TUNING)).toEqual([5, 6]); // not onto high E or B
  });

  it('keeps them on every string of a bass, three frets off', () => {
    expect(rootStrings('7', -2, BASS_TUNING)).toEqual([1, 2]);
    for (const name of ['b2', 'b9']) expect(rootStrings(name, 2, BASS_TUNING)).toEqual([3, 4]);
  });

  it('keeps the octave across the G-B pair, three frets off', () => {
    expect(rootStrings('8', 2, STANDARD_TUNING)).toEqual([3, 4, 5, 6]);
    expect(rootStrings('8', -2, STANDARD_TUNING)).toEqual([1, 2, 3, 4]);
  });
});

describe('presets', () => {
  it('hold what was asked for', () => {
    expect([...INTERVAL_PRESETS.foundational].sort()).toEqual(['3', '5', '7', '8', 'b3', 'b5', 'b7'].sort());
    expect([...INTERVAL_PRESETS.core].sort()).toEqual(['3', '5', '7', '8', 'b3', 'b5', 'b7', '2', '9', '4', '11', '6', '13'].sort());
    expect(INTERVAL_PRESETS.all).toHaveLength(22);
  });
});

describe('drawPrompt', () => {
  it('finds a place for every interval, whatever fret or note is chosen', () => {
    const rng = seeded(1);
    for (const tuning of [STANDARD_TUNING, BASS_TUNING])
      for (const name of DRILL_INTERVALS) {
        for (const fret of ROOT_FRETS) {
          const asks = askable([name], { by: 'fret', frets: [fret] }, tuning);
          expect(asks.length).toBeGreaterThan(0);
          for (const ask of asks) {
            const p = drawPrompt(ask, { by: 'fret', frets: [fret] }, tuning, null, rng);
            expect(p.from.fret).toBe(fret);
            expect(validPlace(p.root, name, p.from, p.answer, tuning)).toBe(true);
            expect(intervalShape(p.from, p.answer, tuning)).toEqual(ask.shape);
          }
        }
        for (const root of ROOTS) {
          const asks = askable([name], { by: 'note', roots: [root] }, tuning);
          expect(asks).toHaveLength(SHAPES[name].length); // every shape, on any note
          for (const ask of asks) {
            const p = drawPrompt(ask, { by: 'note', roots: [root] }, tuning, null, rng);
            expect(p.root).toBe(root);
            expect(mod12(p.from.midi)).toBe(pitchClass(root));
            expect(validPlace(p.root, name, p.from, p.answer, tuning)).toBe(true);
          }
        }
      }
  });

  it('never asks from the same square twice in a row, nor for the same pitch', () => {
    const rng = seeded(2);
    let last: Prompt | null = null;
    for (let i = 0; i < 500; i++) {
      const p = drawPrompt({ interval: '3', shape: [1, -1] }, { by: 'fret', frets: [5] }, STANDARD_TUNING, last, rng);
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
      last = drawPrompt({ interval: '5', shape: [1, 2] }, { by: 'fret', frets: askedFrets({ ...DEFAULT_INTERVALS, fretPick: 'random', fretRange: [3, 7] }) }, STANDARD_TUNING, last, rng);
      seen.add(last.from.fret);
    }
    expect([...seen].sort()).toEqual([3, 4, 5, 6, 7]);
  });

  it('asks a note chosen under two names as often as any other', () => {
    const rng = seeded(3);
    const seen: Record<string, number> = {};
    let last: Prompt | null = null;
    for (let i = 0; i < 6000; i++) {
      last = drawPrompt({ interval: '5', shape: [2, -3] }, { by: 'note', roots: ['C', 'C#', 'Db', 'E'] }, STANDARD_TUNING, last, rng);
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
  it('starts even across shapes, on every instrument', () => {
    for (const tuning of [STANDARD_TUNING, BASS_TUNING])
      for (let seed = 1; seed < 50; seed++) {
        const counts = tally(shapeBag(askable(DRILL_INTERVALS, ANYWHERE, tuning), [], seeded(seed)).map(keyOf));
        expect(counts.size).toBe(40);
        for (const n of counts.values()) expect(n).toBe(perShape(40));
      }
  });

  it('gives each interval as much as it has shapes', () => {
    const groups = tally(shapeBag(askable(['3', 'b5'], ANYWHERE, STANDARD_TUNING), []).map((a) => a.interval));
    expect([groups.get('3'), groups.get('b5')]).toEqual([4 * perShape(6), 2 * perShape(6)]);
  });

  it('deals the copies of a shape out to its names evenly', () => {
    const total: Record<string, number> = {};
    for (let seed = 1; seed <= 600; seed++)
      for (const a of shapeBag(askable(['3', 'b3', '#2', '#9'], ANYWHERE, STANDARD_TUNING), [], seeded(seed * 7919))) total[a.interval] = (total[a.interval] ?? 0) + 1;
    for (const name of ['b3', '#2', '#9']) expect(Math.abs(total[name] / total['3'] - 1 / 3)).toBeLessThan(0.05);
  });

  it('gives the weaker name of a shape more of its copies', () => {
    const asks = askable(['3', '4', '11'], ANYWHERE, STANDARD_TUNING);
    const tries = history(asks, (a) => ({ ms: a.interval === '11' && keyOf(a) === '1:0' ? 3000 : 1000 }));
    const total = new Map<string, number>();
    for (let seed = 1; seed <= 300; seed++)
      for (const a of shapeBag(asks, tries, seeded(seed * 7919))) total.set(`${a.interval}/${keyOf(a)}`, (total.get(`${a.interval}/${keyOf(a)}`) ?? 0) + 1);
    expect(total.get('11/1:0')!).toBeGreaterThan(1.8 * total.get('4/1:0')!);
    // Its other shapes stay even between the names.
    expect(Math.abs(total.get('11/-1:-2')! / total.get('4/-1:-2')! - 1)).toBeLessThan(0.15);
  });

  it('favors the weaker of two shapes, though it then repeats', () => {
    const asks = askable(['b5'], ANYWHERE, STANDARD_TUNING);
    const bag = (ms: number) => tally(shapeBag(asks, history(asks, (a) => ({ ms: keyOf(a) === '1:1' ? ms : 1000 })), seeded(1)).map(keyOf));
    expect([...bag(1000).values()]).toEqual([4, 4]);
    expect(bag(1500).get('1:1')).toBe(5);
    expect([bag(3000).get('1:1'), bag(3000).get('-1:-1')]).toEqual([6, 2]);
  });

  it('asks slow and missed shapes more, not the whole interval', () => {
    const asks = askable(['3', '5', '9', '2'], ANYWHERE, STANDARD_TUNING);
    // One of the 5s slow, one shape of the 2 and 9 often missed.
    const tries = history(asks, (a) => (keyOf(a) === '1:2' ? { ms: 3000 } : keyOf(a) === '0:2' ? { missed: 24 } : {}));
    const counts = tally(shapeBag(asks, tries, seeded(1)).map(keyOf));
    for (const [key, n] of counts) {
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(MAX_COPIES);
      if (key !== '1:2' && key !== '0:2') {
        expect(counts.get('1:2')!).toBeGreaterThan(n);
        expect(counts.get('0:2')!).toBeGreaterThan(n);
      }
    }
  });

  it('holds only shapes that fit the chosen roots', () => {
    // Four frets down from fret 1 is off the neck.
    const keys = askable(['3', 'b6'], { by: 'fret', frets: [1] }, STANDARD_TUNING).map(keyOf);
    expect(keys).toContain('0:4');
    expect(keys).not.toContain('0:-4');
    expect(keys).not.toContain('-1:-3');
  });

  it('knows the interval a shape sounds', () => {
    for (const name of DRILL_INTERVALS) for (const shape of SHAPES[name]) expect(shapeGroup(shapeKey(...shape))).toBe(intervalGroup(name));
  });

  it('keeps the newest tries of each shape under each name', () => {
    const t = (frets: number, at: number, interval = '5'): ShapeTry => ({ interval, strings: 1, frets, at, ms: 1000, interrupted: false, wrong: 0 });
    const list = [...Array.from({ length: 40 }, (_, i) => t(0, i, '4')), t(0, 1, '11'), t(-1, 1, '3')];
    const kept = latestPerAsk(list);
    expect(kept).toHaveLength(32);
    expect(Math.min(...kept.filter((x) => x.interval === '4').map((x) => x.at))).toBe(10);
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
