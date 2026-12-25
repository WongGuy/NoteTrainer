import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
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
  latestPerAsk,
  shapeKey,
  type Prompt,
  type RootChoice,
} from '../shared/intervals';
import { computeStats, fretTalliesFromRecords, rangeStart, rowFromRecord, shapeStepsFromRecords, shapeTry, statsFromRecords } from '../shared/stats';
import type { AttemptRecord, ShapeStep } from '../shared/types';
import { shapeStepsSql, shapeTriesSql } from '../worker/shapeSteps';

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
    ...extra,
  };
}

const records = [
  rec(NOW - 1 * HOUR, 'C', '1', 900, { wrong: [61, 62] }),
  rec(NOW - 2 * HOUR, 'C', '3', 1500),
  rec(NOW - 3 * HOUR, 'G', '1', 700, { interrupted: true, autoPaused: true }),
  rec(NOW - 50 * HOUR, 'G', '5', 400), // two days ago
  rec(NOW - 20 * 24 * HOUR, 'Db', '1', 2000), // only in 30d / all
];

describe('guest stats (computed in the page)', () => {
  it('match what the server computes for the same rows', () => {
    for (const range of ['today', '7d', '30d', 'all'] as const) {
      const page = statsFromRecords(records, range, 0, NOW);
      // What the Worker does: filter by range, order by time, computeStats.
      const start = range === 'all' ? 0 : range === 'today' ? Date.UTC(2026, 11, 13) : Date.UTC(2026, 11, 13) - (range === '7d' ? 6 : 29) * 24 * HOUR;
      const server = computeStats(
        records.filter((r) => r.at >= start).sort((a, b) => a.at - b.at).map(rowFromRecord),
        range,
        0,
      );
      expect(page).toEqual(server);
    }
  });

  it('count answers, wrong notes and timeouts by range', () => {
    const today = statsFromRecords(records, 'today', 0, NOW);
    expect(today.totals.n).toBe(3);
    expect(today.totals.wrong).toBe(2);
    expect(today.totals.timeouts).toBe(1);
    expect(statsFromRecords(records, '7d', 0, NOW).totals.n).toBe(4);
    expect(statsFromRecords(records, 'all', 0, NOW).totals.n).toBe(5);
    expect(statsFromRecords([], '7d', 0, NOW).totals.n).toBe(0);
  });

  it('leave fretboard answers out (the fretboard has its own stats)', () => {
    const fretboard = rec(NOW - HOUR, 'A', '1', 700, { id: 'fb1', mode: 'fretboard', midi: 45, string: 6, fret: 5 });
    expect(statsFromRecords([...records, fretboard], 'all', 0, NOW).totals.n).toBe(5);
    expect(statsFromRecords([...records, { ...fretboard, mode: 'chords' as const, string: undefined, fret: undefined }], 'all', 0, NOW).totals.n).toBe(6);
  });
});

describe('fretboard squares per day or session', () => {
  const box = { loString: 1, hiString: 3, loFret: 0, hiFret: 3 }; // 4x3
  const fret = (at: number, string: number, fretNo: number, ms: number, extra: Partial<AttemptRecord> = {}) =>
    rec(at, 'A', '1', ms, { mode: 'fretboard', string, fret: fretNo, box, ...extra });
  const tz = 300; // UTC-5: NOW is 13:00 local on the 13th
  const records = [
    fret(NOW - 1 * HOUR, 3, 2, 1000, { segmentId: 's2' }),
    fret(NOW - 2 * HOUR, 3, 2, 3000, { segmentId: 's2', wrong: [60] }),
    fret(NOW - 3 * HOUR, 3, 2, 9000, { interrupted: true }),
    fret(NOW - 14 * HOUR, 3, 2, 2000, { segmentId: 's0' }), // 23:00 local on the 12th
    fret(NOW - 1 * HOUR, 3, 2, 600, { segmentId: 's2', box: undefined }), // saved without a box
    fret(NOW - 1 * HOUR, 5, 0, 500, { segmentId: 's2' }),
    fret(NOW - 1 * HOUR, 3, 2, 800, { segmentId: 's2', instrument: 'bass' }),
    rec(NOW - 1 * HOUR, 'C', '1', 700), // chord tones
  ];
  const at = (h: number) => NOW - h * HOUR;

  it('sums each square by box size and local day, first try first', () => {
    expect(fretTalliesFromRecords(records, 'guitar', 'day', 'all', tz, NOW)).toEqual([
      { string: 3, fret: 2, day: '2026-12-12', session: null, at: at(14), box, size: '4x3', n: 1, timed: 1, sumMs: 2000, missed: 0 },
      { string: 3, fret: 2, day: '2026-12-13', session: null, at: at(3), box, size: '4x3', n: 3, timed: 2, sumMs: 4000, missed: 1 },
      { string: 3, fret: 2, day: '2026-12-13', session: null, at: at(1), box: null, size: null, n: 1, timed: 1, sumMs: 600, missed: 0 },
      { string: 5, fret: 0, day: '2026-12-13', session: null, at: at(1), box, size: '4x3', n: 1, timed: 1, sumMs: 500, missed: 0 },
    ]);
  });

  it('or by session, within the range', () => {
    expect(fretTalliesFromRecords(records, 'guitar', 'session', 'today', tz, NOW)).toEqual([
      { string: 3, fret: 2, day: '2026-12-13', session: 's1', at: at(3), box, size: '4x3', n: 1, timed: 0, sumMs: 0, missed: 0 },
      { string: 3, fret: 2, day: '2026-12-13', session: 's2', at: at(2), box, size: '4x3', n: 2, timed: 2, sumMs: 4000, missed: 1 },
      { string: 3, fret: 2, day: '2026-12-13', session: 's2', at: at(1), box: null, size: null, n: 1, timed: 1, sumMs: 600, missed: 0 },
      { string: 5, fret: 0, day: '2026-12-13', session: 's2', at: at(1), box, size: '4x3', n: 1, timed: 1, sumMs: 500, missed: 0 },
    ]);
  });
});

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
    expect(ALL_SHAPES).toHaveLength(36);
    expect(new Set(ALL_SHAPES.map((x) => shapeKey(x.strings, x.frets))).size).toBe(36);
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
    const steps = shapeStepsFromRecords(records, 'guitar', 'day', 'all', tz, NOW);
    expect(steps.map((x) => x.at)).toEqual([...steps.map((x) => x.at)].sort((a, b) => a - b));
    const newest = new Map(steps.map((x) => [shapeKey(x.strings, x.frets), x]));
    expect([...newest.values()].reduce((n, x) => n + x.total, 0)).toBe(records.filter((a) => a.mode === 'intervals').length);
    for (const x of steps) expect(x.n).toBe(Math.min(30, x.total));
    expect(shapeStepsFromRecords(records, 'bass', 'day', 'all', tz, NOW)).toEqual([]);
  });

  it("matches the Worker's query", () => {
    const migrations = new URL('../worker/migrations/', import.meta.url);
    for (const instrument of ['guitar', 'bass'] as const) {
      const db = new DatabaseSync(':memory:');
      for (const f of readdirSync(migrations).sort()) db.exec(readFileSync(new URL(f, migrations), 'utf8'));
      db.exec('PRAGMA foreign_keys = OFF');
      const records = answered(instrument);
      const add = db.prepare(
        `INSERT INTO attempts (user_id, id, segment_id, at, root, interval, target_pc, response_ms, interrupted, auto_paused, wrong, wrong_count,
           source, mode, midi, string_no, fret, root_string, root_fret, instrument)
         VALUES (1, ?, ?, ?, ?, ?, 0, ?, ?, 0, ?, ?, 'helper', ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const a of records)
        add.run(a.id, a.segmentId, a.at, a.root, a.interval, a.responseMs, +a.interrupted, JSON.stringify(a.wrong), a.wrong.length, a.mode!, a.midi!, a.string!, a.fret!, a.rootString!, a.rootFret!, instrument);
      const tries = db.prepare(shapeTriesSql(instrument)).all(1, instrument).map((r) => ({
        interval: r.interval, strings: r.strings, frets: r.frets, at: r.at, ms: r.response_ms, interrupted: !!r.interrupted, wrong: r.wrong_count,
      }));
      const newest = latestPerAsk(records.filter((a) => a.mode === 'intervals').map((a) => shapeTry(a)!));
      expect(tries.length).toBeGreaterThan(200);
      expect(tries.sort((a, b) => Number(b.at) - Number(a.at))).toEqual(newest);
      for (const by of ['day', 'session'] as const)
        for (const range of ['7d', 'all'] as const) {
          const rows = db.prepare(shapeStepsSql(instrument, by, tz)).all(1, instrument, rangeStart(range, NOW, tz)) as unknown as ShapeStep[];
          const page = shapeStepsFromRecords(records, instrument, by, range, tz, NOW);
          expect(rows.length).toBeGreaterThan(20);
          expect(rows).toHaveLength(page.length);
          rows.forEach((row, i) => {
            const { meanMs, errorRate, ...rest } = page[i];
            expect({ ...row, meanMs: 0, errorRate: 0 }).toEqual({ ...rest, meanMs: 0, errorRate: 0 });
            if (meanMs == null) expect(row.meanMs).toBeNull();
            else expect(row.meanMs).toBeCloseTo(meanMs, 6);
            expect(row.errorRate).toBeCloseTo(errorRate, 9);
          });
        }
    }
  });
});
