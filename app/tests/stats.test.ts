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
import { computeStats, rangeStart, rowFromRecord, shapeStepsFromRecords, shapeTry, statsFromRecords } from '../shared/stats';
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
    const steps = shapeStepsFromRecords(records, 'guitar', false, 'day', 'all', tz, NOW);
    expect(steps.map((x) => x.at)).toEqual([...steps.map((x) => x.at)].sort((a, b) => a - b));
    const newest = new Map(steps.map((x) => [shapeKey(x.strings, x.frets), x]));
    expect([...newest.values()].reduce((n, x) => n + x.total, 0)).toBe(records.filter((a) => a.mode === 'intervals').length);
    for (const x of steps) expect(x.n).toBe(Math.min(30, x.total));
    expect(shapeStepsFromRecords(records, 'bass', false, 'day', 'all', tz, NOW)).toEqual([]);
  });

  it('counts each name a shape was asked as apart when asked to', () => {
    const at = { mode: 'intervals' as const, string: 4, fret: 6, rootString: 5, rootFret: 5 };
    const records = [
      rec(NOW - 3 * HOUR, 'D', '#4', 1000, at),
      rec(NOW - 2 * HOUR, 'D', 'b5', 3000, { ...at, wrong: [60] }),
      rec(NOW - 1 * HOUR, 'D', '#4', 2000, at),
    ];
    const steps = (names: boolean) =>
      shapeStepsFromRecords(records, 'guitar', names, 'day', 'all', 0, NOW).map((x) => [x.name, x.strings, x.frets, x.total, x.meanMs, x.errorRate]);
    expect(steps(false)).toEqual([[null, 1, 1, 3, 2000, 1 / 3]]);
    expect(steps(true)).toEqual([['b5', 1, 1, 1, 3000, 1], ['#4', 1, 1, 2, 1500, 0]]);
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
      for (const [by, names] of [['day', false], ['session', false], ['day', true], ['session', true]] as const)
        for (const range of ['7d', 'all'] as const) {
          const rows = db.prepare(shapeStepsSql(instrument, names, by, tz)).all(1, instrument, rangeStart(range, NOW, tz)) as unknown as ShapeStep[];
          const page = shapeStepsFromRecords(records, instrument, names, by, range, tz, NOW);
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
