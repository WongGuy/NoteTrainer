import { describe, expect, it } from 'vitest';
import { computeStats, fretTalliesFromRecords, rowFromRecord, statsFromRecords } from '../shared/stats';
import type { AttemptRecord } from '../shared/types';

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
