import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { boxKey, boxSize, type FretBox } from '../shared/fretboard';
import { fretStepsFromRecords, fretTalliesFromRecords, rangeStart } from '../shared/stats';
import type { AttemptRecord, FretStep, FretTally } from '../shared/types';
import { fretStepsSql, fretTalliesSql } from '../worker/fretStats';
import { boxTrends, latestBoxStats, overallTrend } from '../web/src/lib/fretTrend';
import { under } from '../web/src/lib/trendPlot';

const NOW = Date.UTC(2026, 11, 13, 18, 0, 0);
const HOUR = 3_600_000;
const tz = 300; // UTC-5: NOW is 13:00 local on the 13th
const at = (h: number) => NOW - h * HOUR;
const box: FretBox = { loString: 1, hiString: 3, loFret: 0, hiFret: 3 }; // 4x3
const box2: FretBox = { loString: 4, hiString: 6, loFret: 0, hiFret: 3 };

let id = 0;
/** A fretboard answer `h` hours ago. */
const fret = (h: number, string: number, fretNo: number, ms: number, extra: Partial<AttemptRecord> = {}): AttemptRecord => ({
  id: `f${id++}`,
  segmentId: 's1',
  at: at(h),
  root: 'A',
  interval: '1',
  targetPc: 0,
  responseMs: ms,
  interrupted: false,
  autoPaused: false,
  wrong: [],
  source: 'browser',
  mode: 'fretboard',
  string,
  fret: fretNo,
  box,
  ...extra,
});

describe('fretboard squares per day or session', () => {
  const records = [
    fret(1, 3, 2, 1000, { segmentId: 's2' }),
    fret(2, 3, 2, 3000, { segmentId: 's2', wrong: [60] }),
    fret(3, 3, 2, 9000, { interrupted: true }),
    fret(14, 3, 2, 2000, { segmentId: 's0' }), // 23:00 local on the 12th
    fret(1, 3, 2, 600, { segmentId: 's2', box: undefined }), // saved without a box
    fret(1, 5, 0, 500, { segmentId: 's2' }),
    fret(1, 3, 2, 800, { segmentId: 's2', instrument: 'bass' }),
    fret(1, 3, 2, 700, { mode: 'chords', string: undefined, fret: undefined, box: undefined }), // chord tones
  ];

  it('sums each square by box size and local day, first try first, with its averages by then', () => {
    expect(fretTalliesFromRecords(records, 'guitar', 'day', 'all', tz, NOW)).toEqual({
      before: [],
      tallies: [
        { string: 3, fret: 2, day: '2026-12-12', session: null, at: at(14), box, size: '4x3', n: 1, timed: 1, sumMs: 2000, missed: 0, avgMs: 2000, errorRate: 0 },
        { string: 3, fret: 2, day: '2026-12-13', session: null, at: at(3), box, size: '4x3', n: 3, timed: 2, sumMs: 4000, missed: 1, avgMs: 2000, errorRate: 1 / 4 },
        { string: 3, fret: 2, day: '2026-12-13', session: null, at: at(1), box: null, size: null, n: 1, timed: 1, sumMs: 600, missed: 0, avgMs: 600, errorRate: 0 },
        { string: 5, fret: 0, day: '2026-12-13', session: null, at: at(1), box, size: '4x3', n: 1, timed: 1, sumMs: 500, missed: 0, avgMs: 500, errorRate: 0 },
      ],
    });
  });

  it('or by session, within the range, the averages reaching back before it', () => {
    expect(fretTalliesFromRecords(records, 'guitar', 'session', 'today', tz, NOW)).toEqual({
      before: [
        { string: 3, fret: 2, day: '2026-12-12', session: null, at: at(14), box, size: '4x3', n: 1, timed: 1, sumMs: 2000, missed: 0, avgMs: 2000, errorRate: 0 },
      ],
      tallies: [
        { string: 3, fret: 2, day: '2026-12-13', session: 's1', at: at(3), box, size: '4x3', n: 1, timed: 0, sumMs: 0, missed: 0, avgMs: 2000, errorRate: 0 },
        { string: 3, fret: 2, day: '2026-12-13', session: 's2', at: at(2), box, size: '4x3', n: 2, timed: 2, sumMs: 4000, missed: 1, avgMs: 2000, errorRate: 1 / 4 },
        { string: 3, fret: 2, day: '2026-12-13', session: 's2', at: at(1), box: null, size: null, n: 1, timed: 1, sumMs: 600, missed: 0, avgMs: 600, errorRate: 0 },
        { string: 5, fret: 0, day: '2026-12-13', session: 's2', at: at(1), box, size: '4x3', n: 1, timed: 1, sumMs: 500, missed: 0, avgMs: 500, errorRate: 0 },
      ],
    });
  });

  it('averages only the newest 30 tries', () => {
    const many = Array.from({ length: 40 }, (_, i) => fret(1 - i / 100, 3, 2, i < 10 ? 9000 : 1000, { wrong: i < 10 ? [60] : [] }));
    const [d] = fretTalliesFromRecords(many, 'guitar', 'day', 'all', tz, NOW).tallies;
    expect(d).toMatchObject({ n: 40, missed: 10, avgMs: 1000, errorRate: 0 });
  });
});

describe('the fretboard charts', () => {
  const trends = (records: AttemptRecord[], range: 'today' | 'all') => {
    const { tallies, before } = fretTalliesFromRecords(records, 'guitar', 'session', range, tz, NOW);
    return { tallies, before, boxes: boxTrends(tallies, before, 'speed', true), overall: overallTrend(tallies, before, true) };
  };
  const records = [
    fret(20, 1, 0, 1000, { segmentId: 'a' }), // 60 a minute, yesterday
    fret(20, 1, 1, 2000, { segmentId: 'a' }), // 30
    fret(3, 1, 0, 3000, { segmentId: 'b' }), // averages 2000 with the first: 30
    fret(2, 5, 0, 1500, { segmentId: 'c', box: box2 }), // 40
  ];

  it("plot a box as the mean of all its squares' averages, those not played in a session too", () => {
    const { boxes, tallies, before } = trends(records, 'all');
    expect(boxes.map((b) => [b.key, b.points.map((p) => [p.v, p.lo, p.hi, p.n])])).toEqual([
      [boxKey(box), [[45, 30, 60, 2], [30, 30, 30, 1]]],
      [boxKey(box2), [[40, 40, 40, 1]]],
    ]);
    expect(latestBoxStats(tallies, before, box, 'speed', true)?.v).toBe(30);
  });

  it('are the same for a shorter range, only cut', () => {
    expect(trends(records, 'today').boxes[0].points.map((p) => p.v)).toEqual([30]);
    expect(trends(records, 'today').overall.map((p) => p.v)).toEqual(trends(records, 'all').overall.slice(1).map((p) => p.v));
  });

  it('count a box as 0 overall until its first session, so a new one never lowers the line', () => {
    const { overall } = trends(records, 'all');
    expect(overall.map((p) => p.v)).toEqual([45 / 2, 30 / 2, (30 + 40) / 2]);
    expect(overall.map((p) => p.played)).toEqual([45, 20, 40]); // each session by itself
    expect(overall.map((p) => p.box)).toEqual([box, box, box2]);
  });

  it('shade the middle half of the squares overall, those of a box not played yet at 0', () => {
    const { overall } = trends(records, 'all');
    // 60 and 30 with box2's twelve squares at 0; then 30, 30 and 40 with every box played.
    expect(overall.map((p) => [p.lo, p.hi])).toEqual([[0, 0], [0, 0], [30, 35]]);
  });
});

describe('the line under the pointer', () => {
  const a = { points: [10, 50], squares: [[18, 40], [80]] };
  const b = { points: [12, 52], squares: [[13]] };
  const from = (x: number) => (p: number) => Math.abs(p - x);

  it('is the nearest box within reach, never a square, with none selected', () => {
    expect(under([a, b], null, from(13))).toEqual({ box: b, point: 12, square: null });
    expect(under([a, b], null, from(80))).toBeNull();
  });

  it('is only ever one of the selected box', () => {
    expect(under([a, b], a, from(52))).toEqual({ box: a, point: 50, square: null }); // right on b's
    expect(under([a, b], a, from(80))).toEqual({ box: null, point: null, square: 80 });
    expect(under([a, { points: [120], squares: [] }], a, from(120))).toBeNull();
    // The box's own line, unless a square's is clearly nearer.
    expect(under([a, b], a, from(13))).toEqual({ box: a, point: 10, square: null });
    expect(under([a, b], a, from(18))).toEqual({ box: null, point: null, square: 18 });
  });
});

describe("the Worker's queries", () => {
  /** Seeded answers over 40 days, in sessions of one box each, some paused, missed or saved without a box. */
  function answered(): AttemptRecord[] {
    let s = 7;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const boxes = [box, box2, { loString: 1, hiString: 1, loFret: 0, hiFret: 11 }];
    return Array.from({ length: 2400 }, (_, i) => {
      const session = Math.floor(i / 40);
      const b = boxes[(session + 1) % 3]; // the last session, today, in a 4x3 one
      const pick = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
      return fret((2400 - i) * 0.4, pick(b.loString, b.hiString), pick(b.loFret, b.hiFret), 500 + Math.floor(rnd() * 3000), {
        segmentId: `s${session}`,
        root: rnd() < 0.5 ? 'A#' : 'Bb',
        box: session === 5 ? undefined : b,
        interrupted: rnd() < 0.1,
        wrong: rnd() < 0.2 ? [60] : [],
      });
    });
  }

  const records = answered();
  const db = new DatabaseSync(':memory:');
  const migrations = new URL('../worker/migrations/', import.meta.url);
  for (const f of readdirSync(migrations).sort()) db.exec(readFileSync(new URL(f, migrations), 'utf8'));
  db.exec('PRAGMA foreign_keys = OFF');
  const add = db.prepare(
    `INSERT INTO attempts (user_id, id, segment_id, at, root, interval, target_pc, response_ms, interrupted, auto_paused, wrong, wrong_count,
       source, mode, string_no, fret, box_lo_string, box_hi_string, box_lo_fret, box_hi_fret, instrument)
     VALUES (1, ?, ?, ?, ?, '1', 0, ?, ?, 0, '[]', ?, 'helper', 'fretboard', ?, ?, ?, ?, ?, ?, 'guitar')`,
  );
  for (const a of records)
    add.run(
      a.id, a.segmentId, a.at, a.root, a.responseMs, +a.interrupted, a.wrong.length, a.string!, a.fret!,
      a.box?.loString ?? null, a.box?.hiString ?? null, a.box?.loFret ?? null, a.box?.hiFret ?? null,
    );

  /** Rows in one order, their averages rounded. */
  const tidy = (list: object[]) =>
    list.map((r) => JSON.stringify(Object.entries(r).sort(), (_, v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v))).sort();

  const cases = (['day', 'session'] as const).flatMap((by) => (['today', '7d', 'all'] as const).map((range) => [by, range] as const));

  it.each(cases)('match the page for the charts, by %s, %s', (by, range) => {
    const rows = db.prepare(fretTalliesSql(by, tz)).all(1, 'guitar', rangeStart(range, NOW, tz)) as Record<string, number>[];
    const got: { tallies: FretTally[]; before: FretTally[] } = { tallies: [], before: [] };
    for (const { inRange, loString, hiString, loFret, hiFret, ...t } of rows) {
      const b = loString == null ? null : { loString, hiString, loFret, hiFret };
      (inRange ? got.tallies : got.before).push({ ...t, box: b, size: b && boxSize(b) } as unknown as FretTally);
    }
    const page = fretTalliesFromRecords(records, 'guitar', by, range, tz, NOW);
    expect(tidy(got.tallies)).toEqual(tidy(page.tallies));
    expect(tidy(got.before)).toEqual(tidy(page.before));
    expect(got.before.length > 0).toBe(range !== 'all');
  });

  it.each(cases)('match the page for the heatmap, by %s, %s', (by, range) => {
    for (const names of [false, true]) {
      const rows = db.prepare(fretStepsSql(by, tz, names)).all(1, 'guitar', rangeStart(range, NOW, tz), 4, 3) as unknown as FretStep[];
      const page = fretStepsFromRecords(records, 'guitar', '4x3', names, by, range, tz, NOW);
      expect(tidy(rows)).toEqual(tidy(page));
      expect(rows.length).toBeGreaterThan(5);
      expect(rows.some((r) => r.name != null)).toBe(names);
    }
  });
});
