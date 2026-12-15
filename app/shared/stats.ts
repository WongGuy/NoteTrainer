// Statistics over attempt rows. Used by the Worker for accounts and by the page for guests.

import { INTERVAL_NAMES, ROOTS } from './theory';
import type { AttemptRecord, StatsDay, StatsGroup, StatsRange, StatsResponse } from './types';

export interface AttemptRow {
  at: number;
  root: string;
  interval: string;
  response_ms: number;
  interrupted: number;
  auto_paused: number;
  wrong_count: number;
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const v = [...values].sort((a, b) => a - b);
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

const DAY_MS = 86_400_000;

/**
 * Start (epoch ms) of the range, given the client's UTC offset in minutes
 * (as returned by `Date.prototype.getTimezoneOffset`, e.g. 480 for UTC-8).
 */
export function rangeStart(range: StatsRange, now: number, tzOffsetMin: number): number {
  if (range === 'all') return 0;
  const localNow = now - tzOffsetMin * 60_000;
  const localMidnight = Math.floor(localNow / DAY_MS) * DAY_MS;
  const days = range === 'today' ? 0 : range === '7d' ? 6 : 29;
  return localMidnight - days * DAY_MS + tzOffsetMin * 60_000;
}

export function localDay(at: number, tzOffsetMin: number): string {
  return new Date(at - tzOffsetMin * 60_000).toISOString().slice(0, 10);
}

function group(rows: AttemptRow[], keyOf: (r: AttemptRow) => string, order: readonly string[]): StatsGroup[] {
  const map = new Map<string, AttemptRow[]>();
  for (const r of rows) {
    const k = keyOf(r);
    let list = map.get(k);
    if (!list) map.set(k, (list = []));
    list.push(r);
  }
  return order
    .filter((k) => map.has(k))
    .map((key) => {
      const list = map.get(key)!;
      return {
        key,
        n: list.length,
        medianMs: median(list.filter((r) => !r.interrupted).map((r) => r.response_ms)),
        wrong: list.reduce((s, r) => s + r.wrong_count, 0),
        timeouts: list.filter((r) => r.auto_paused).length,
      };
    });
}

export function computeStats(rows: AttemptRow[], range: StatsRange, tzOffsetMin: number): StatsResponse {
  const n = rows.length;
  const wrong = rows.reduce((s, r) => s + r.wrong_count, 0);
  const days = new Map<string, AttemptRow[]>();
  for (const r of rows) {
    const d = localDay(r.at, tzOffsetMin);
    let list = days.get(d);
    if (!list) days.set(d, (list = []));
    list.push(r);
  }
  const daily: StatsDay[] = [...days.keys()].sort().map((day) => {
    const list = days.get(day)!;
    const w = list.reduce((s, r) => s + r.wrong_count, 0);
    return {
      day,
      n: list.length,
      medianMs: median(list.filter((r) => !r.interrupted).map((r) => r.response_ms)),
      accuracy: list.length + w ? list.length / (list.length + w) : null,
    };
  });
  return {
    range,
    totals: {
      n,
      wrong,
      accuracy: n + wrong ? n / (n + wrong) : null,
      medianMs: median(rows.filter((r) => !r.interrupted).map((r) => r.response_ms)),
      timeouts: rows.filter((r) => r.auto_paused).length,
    },
    byRoot: group(rows, (r) => r.root, ROOTS),
    byInterval: group(rows, (r) => r.interval, INTERVAL_NAMES),
    daily,
  };
}

/** The same row shape the Worker reads from D1, built from a client-side record. */
export function rowFromRecord(a: AttemptRecord): AttemptRow {
  return {
    at: a.at,
    root: a.root,
    interval: a.interval,
    response_ms: a.responseMs,
    interrupted: a.interrupted ? 1 : 0,
    auto_paused: a.autoPaused ? 1 : 0,
    wrong_count: a.wrong.length,
  };
}

/**
 * Stats over records held in the page (guest mode), filtered exactly as the
 * Worker does: chord-tone answers only (the fretboard keeps its own stats).
 */
export function statsFromRecords(
  records: AttemptRecord[],
  range: StatsRange,
  tzOffsetMin: number,
  now = Date.now(),
): StatsResponse {
  const since = rangeStart(range, now, tzOffsetMin);
  const rows = records
    .filter((a) => a.at >= since && (a.mode ?? 'chords') === 'chords')
    .sort((x, y) => x.at - y.at)
    .map(rowFromRecord);
  return computeStats(rows, range, tzOffsetMin);
}
