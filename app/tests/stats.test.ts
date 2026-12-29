import { describe, expect, it } from 'vitest';
import { INSTRUMENTS, type InstrumentId } from '../shared/instruments';
import {
  ALL_SHAPES,
  DRILL_INTERVALS,
  ROOT_FRETS,
  answers,
  askable,
  drawPrompt,
  intervalGroup,
  intervalShape,
  shapeKey,
  type Prompt,
  type RootChoice,
} from '../shared/intervals';
import { shapeSteps, shapeTry } from '../shared/stats';
import type { AttemptRecord } from '../shared/types';
import { stored } from './db';

const NOW = Date.UTC(2026, 11, 13, 18, 0, 0);
const HOUR = 3_600_000;

function rec(at: number, root: string, interval: string, responseMs: number, extra: Partial<AttemptRecord> = {}): AttemptRecord {
  return {
    id: `a${at}`,
    segmentId: 's1',
    at,
    root,
    interval,
    targetPc: 0,
    responseMs,
    interrupted: false,
    autoPaused: false,
    wrong: [],
    source: 'browser',
    mode: 'intervals',
    ...extra,
  };
}

describe('interval shapes over time', () => {
  const tz = 300; // UTC-5
  /** Seeded answers over 40 days: every shape that fits, some paused, missed or from Learn. */
  function answered(instrument: InstrumentId): AttemptRecord[] {
    let s = 11;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const { tuning } = INSTRUMENTS[instrument];
    let last: Prompt | null = null;
    const out: AttemptRecord[] = [];
    for (let i = 0; i < 1500; i++) {
      const roots: RootChoice = { by: 'fret', frets: ROOT_FRETS };
      const asks = askable([['b3', '5', '9', '#4'][i % 4]], roots, tuning);
      const p: Prompt = drawPrompt(asks[Math.floor(rnd() * asks.length)], roots, tuning, last, rnd);
      last = p;
      const at = NOW - (1500 - i) * 0.64 * HOUR;
      out.push(
        rec(at, p.root, p.interval, 500 + Math.floor(rnd() * 3000), {
          id: `i${i}`,
          segmentId: `s${Math.floor(i / 60)}`,
          mode: i % 9 === 8 ? 'intervals-learn' : 'intervals',
          instrument,
          interrupted: rnd() < 0.1,
          wrong: rnd() < 0.2 ? [60, 61] : [],
          midi: p.answer.midi,
          string: p.answer.string,
          fret: p.answer.fret,
          rootString: p.from.string,
          rootFret: p.from.fret,
        }),
      );
    }
    return out;
  }

  it('knows each shape once, at its own place around the root', () => {
    expect(ALL_SHAPES).toHaveLength(40);
    expect(new Set(ALL_SHAPES.map((x) => shapeKey(x.strings, x.frets))).size).toBe(40);
    // Every shape an answer can have is one of them, across the G-B pair too.
    const known = new Map(ALL_SHAPES.map((x) => [shapeKey(x.strings, x.frets), x.name]));
    for (const { tuning } of Object.values(INSTRUMENTS))
      for (const name of DRILL_INTERVALS)
        for (let string = 1; string <= tuning.length; string++)
          for (const fret of ROOT_FRETS)
            for (const a of answers(name, { string, fret }, tuning)) {
              const at = known.get(shapeKey(...intervalShape({ string, fret }, a, tuning)));
              expect(at && intervalGroup(at)).toBe(intervalGroup(name));
            }
  });

  it('counts the newest 30 tries of a shape as of each day, and leaves Learn out', () => {
    const records = answered('guitar');
    const steps = shapeSteps(records, 'guitar', false, 'day', 'all', tz, NOW);
    expect(steps.map((x) => x.at)).toEqual([...steps.map((x) => x.at)].sort((a, b) => a - b));
    const newest = new Map(steps.map((x) => [shapeKey(x.strings, x.frets), x]));
    expect([...newest.values()].reduce((n, x) => n + x.total, 0)).toBe(records.filter((a) => a.mode === 'intervals').length);
    for (const x of steps) expect(x.n).toBe(Math.min(30, x.total));
    expect(shapeSteps(records, 'bass', false, 'day', 'all', tz, NOW)).toEqual([]);
  });

  it('counts each name a shape was asked as apart when asked to', () => {
    const at = { mode: 'intervals' as const, string: 4, fret: 6, rootString: 5, rootFret: 5 };
    const records = [
      rec(NOW - 3 * HOUR, 'D', '#4', 1000, at),
      rec(NOW - 2 * HOUR, 'D', 'b5', 3000, { ...at, wrong: [60] }),
      rec(NOW - 1 * HOUR, 'D', '#4', 2000, at),
    ];
    const steps = (names: boolean) =>
      shapeSteps(records, 'guitar', names, 'day', 'all', 0, NOW).map((x) => [x.name, x.strings, x.frets, x.total, x.meanMs, x.errorRate]);
    expect(steps(false)).toEqual([[null, 1, 1, 3, 2000, 1 / 3]]);
    expect(steps(true)).toEqual([['b5', 1, 1, 1, 3000, 1], ['#4', 1, 1, 2, 1500, 0]]);
  });

  it('keeps a running average over tries from before the range', () => {
    const at = { mode: 'intervals' as const, string: 4, fret: 6, rootString: 5, rootFret: 5 };
    const DAY = 24 * HOUR;
    // 40 slow tries before the 7 days, then 10 fast ones on each of two days in it.
    const records = [
      ...Array.from({ length: 40 }, (_, i) => rec(NOW - 20 * DAY + i, 'D', '#4', 4000, { ...at, wrong: [60] })),
      ...Array.from({ length: 10 }, (_, i) => rec(NOW - 2 * DAY + i, 'D', '#4', 1000, at)),
      ...Array.from({ length: 10 }, (_, i) => rec(NOW - DAY + i, 'D', '#4', 1000, at)),
    ];
    const steps = shapeSteps(records, 'guitar', false, 'day', '7d', 0, NOW);
    expect(steps.map((x) => [x.total, x.n, x.meanMs, x.errorRate])).toEqual([[10, 10, 1000, 0], [20, 20, 1000, 0]]);
    expect(steps.map((x) => x.running)).toEqual([
      { n: 30, meanMs: 3000, errorRate: 20 / 30 },
      { n: 30, meanMs: 2000, errorRate: 10 / 30 },
    ]);
  });

  it('is the same from answers read back from the database, without those from Learn', () => {
    for (const instrument of ['guitar', 'bass'] as const) {
      const records = answered(instrument);
      const answers = stored(records, 'intervals', instrument);
      expect(answers).toHaveLength(records.filter((a) => a.mode === 'intervals').length);
      expect(answers.map(shapeTry)).toEqual(records.filter((a) => a.mode === 'intervals').map(shapeTry));
      for (const [by, names] of [['day', false], ['session', false], ['day', true], ['session', true]] as const)
        for (const range of ['7d', 'all'] as const) {
          const steps = shapeSteps(answers, instrument, names, by, range, tz, NOW);
          expect(steps.length).toBeGreaterThan(20);
          expect(steps).toEqual(shapeSteps(records, instrument, names, by, range, tz, NOW));
        }
    }
  });
});
