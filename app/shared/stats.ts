// Statistics over answers. The page works out the fretboard's and the intervals'
// itself, from an account's answers (answers.ts) or a guest's; the chord tones' come
// from the Worker for an account.

import { INTERVAL_NAMES, ROOTS } from './theory';
import { STATS_WINDOW, boxSize, summarize, type Tried } from './fretboard';
import { INSTRUMENTS, type InstrumentId } from './instruments';
import { askKey, intervalShape, shapeKey, type ShapeTry } from './intervals';
import type { Answer } from './answers';
import type {
  AttemptRecord,
  FretStep,
  FretTallies,
  FretTally,
  ShapeStep,
  TallyBy,
  StatsDay,
  StatsGroup,
  StatsRange,
  StatsResponse,
} from './types';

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

/** An answer as summarize() reads it. */
const tried = (a: Answer): Tried => ({ at: a.at, ms: a.responseMs, interrupted: a.interrupted, wrong: a.wrong.length });

/** Stats over the newest tries (oldest first) as of the first `count` of them. */
const statsAsOf = (tries: Tried[], count: number) => summarize(tries.slice(Math.max(0, count - STATS_WINDOW), count));

/** Adds to a key's list, and gives the list back. */
function push<T>(map: Map<string, T[]>, key: string, value: T): T[] {
  const list = map.get(key) ?? [];
  if (!list.length) map.set(key, list);
  list.push(value);
  return list;
}

/** One instrument's fretboard answers, oldest first. */
const fretboardAnswers = (records: readonly Answer[], instrument: string) =>
  records
    .filter((a) => a.mode === 'fretboard' && a.string != null && a.fret != null && (a.instrument ?? 'guitar') === instrument)
    .sort((x, y) => x.at - y.at);

/**
 * Each fretboard square's tries per box and local day (or session) in the
 * range, its averages over its newest tries in that box by then, and how it
 * stood when the range began. Sorted by first try.
 */
export function fretTallies(
  records: readonly Answer[],
  instrument: string,
  by: TallyBy,
  range: StatsRange,
  tzOffsetMin: number,
  now = Date.now(),
): FretTallies {
  const since = rangeStart(range, now, tzOffsetMin);
  const map = new Map<string, FretTally>();
  const before = new Map<string, FretTally>();
  const squares = new Map<string, Tried[]>();
  /** Each tally's square, and how many tries it had by the tally's last. */
  const ends = new Map<FretTally, [Tried[], number]>();
  for (const a of fretboardAnswers(records, instrument)) {
    const inRange = a.at >= since;
    const day = localDay(a.at, tzOffsetMin);
    const session = inRange && by === 'session' ? a.segmentId : null;
    const size = a.box ? boxSize(a.box) : null;
    const box = a.box ? { ...a.box } : null;
    const square = `${a.string}:${a.fret}:${box ? `${box.loString}-${box.hiString}:${box.loFret}-${box.hiFret}` : ''}`;
    const to = inRange ? map : before;
    const k = inRange ? `${square}/${session ?? day}` : square;
    let d = to.get(k);
    if (!d) {
      to.set(
        k,
        (d = { string: a.string!, fret: a.fret!, day, session, at: a.at, box, size, n: 0, timed: 0, sumMs: 0, missed: 0, avgMs: null, errorRate: 0 }),
      );
    }
    d.n++;
    if (!a.interrupted) {
      d.timed++;
      d.sumMs += a.responseMs;
    }
    if (a.wrong.length) d.missed++;
    const tries = push(squares, square, tried(a));
    ends.set(d, [tries, tries.length]);
  }
  for (const [d, end] of ends) {
    const { meanMs, errorRate } = statsAsOf(...end);
    d.avgMs = meanMs;
    d.errorRate = errorRate;
  }
  const sorted = (m: Map<string, FretTally>) => [...m.values()].sort((x, y) => x.at - y.at);
  return { tallies: sorted(map), before: sorted(before) };
}

/**
 * Each fretboard square's rolling stats in boxes of one size at the end of every
 * local day (or session) it was played in. Oldest first. With `names`, also
 * apart for each name it was asked as.
 */
export function fretSteps(
  records: readonly Answer[],
  instrument: string,
  size: string,
  names: boolean,
  by: TallyBy,
  range: StatsRange,
  tzOffsetMin: number,
  now = Date.now(),
): FretStep[] {
  const since = rangeStart(range, now, tzOffsetMin);
  const squares = new Map<string, Tried[]>();
  const steps = new Map<string, () => FretStep>();
  for (const a of fretboardAnswers(records, instrument)) {
    if (a.at < since || !a.box || boxSize(a.box) !== size) continue;
    const day = localDay(a.at, tzOffsetMin);
    const session = by === 'session' ? a.segmentId : null;
    for (const name of names ? [null, a.root] : [null]) {
      const square = `${a.string}:${a.fret}/${name ?? ''}`;
      const tries = push(squares, square, tried(a));
      const count = tries.length;
      // Worked out only for the last try of each day or session.
      steps.set(`${square}/${session ?? day}`, () => ({
        string: a.string!, fret: a.fret!, name, day, session, at: a.at, ...statsAsOf(tries, count),
      }));
    }
  }
  return [...steps.values()].map((step) => step()).sort((x, y) => x.at - y.at);
}

/** An intervals answer as the shape it was played as (null: a record without its squares). */
export function shapeTry(a: Answer): ShapeTry | null {
  if (a.string == null || a.fret == null || a.rootString == null || a.rootFret == null) return null;
  const [strings, frets] = intervalShape(
    { string: a.rootString, fret: a.rootFret },
    { string: a.string, fret: a.fret },
    INSTRUMENTS[a.instrument ?? 'guitar'].tuning,
  );
  return { interval: a.interval, strings, frets, at: a.at, ms: a.responseMs, interrupted: a.interrupted, wrong: a.wrong.length };
}

/**
 * Each interval shape's rolling stats at the end of every local day (or session)
 * it was played in. Oldest first. Answers from Learn don't count. With `names`, apart for each interval a shape was asked as (#4, b5 and #11).
 */
export function shapeSteps(
  records: readonly Answer[],
  instrument: InstrumentId,
  names: boolean,
  by: TallyBy,
  range: StatsRange,
  tzOffsetMin: number,
  now = Date.now(),
): ShapeStep[] {
  const since = rangeStart(range, now, tzOffsetMin);
  const shapes = new Map<string, ShapeTry[]>();
  const steps = new Map<string, () => ShapeStep>();
  const mine = records
    .filter((a) => a.mode === 'intervals' && a.at >= since && (a.instrument ?? 'guitar') === instrument)
    .sort((x, y) => x.at - y.at);
  for (const a of mine) {
    const t = shapeTry(a);
    if (!t) continue;
    const { strings, frets } = t;
    const name = names ? t.interval : null;
    const key = name ? askKey(name, [strings, frets]) : shapeKey(strings, frets);
    const tries = push(shapes, key, t);
    const total = tries.length;
    const day = localDay(a.at, tzOffsetMin);
    const session = by === 'session' ? a.segmentId : null;
    steps.set(`${key}/${session ?? day}`, () => ({ strings, frets, name, day, session, at: a.at, total, ...statsAsOf(tries, total) }));
  }
  return [...steps.values()].map((step) => step()).sort((x, y) => x.at - y.at);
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
