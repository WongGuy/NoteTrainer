import { describe, expect, it } from 'vitest';
import { computeStats, rowFromRecord, statsFromRecords } from '../shared/stats';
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
