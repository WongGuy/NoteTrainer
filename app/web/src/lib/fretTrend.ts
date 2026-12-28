// The numbers behind the Stats page's fretboard charts, shared with the board's
// tooltip so all show the same thing. A box's value is the mean of its squares'
// averages over their newest 30 tries in it (see FretTally), so it moves
// steadily from session to session whatever each one's length.

import { ai } from '../../../shared/ai';
import { boxCells, boxKey, cellKey, type FretBox } from '../../../shared/fretboard';
import type { ColorBy, FretTally } from '../../../shared/types';

/** Where a square stood: notes per minute, or the share of tries with no wrong note. */
export const tallyValue = (d: FretTally, colorBy: ColorBy) =>
  colorBy === 'speed' ? (d.avgMs ? 60_000 / d.avgMs : null) : 1 - d.errorRate;

/** The session or day a tally (or an interval shape's step) belongs to. */
export const bucketOf = (d: Pick<FretTally, 'session' | 'day'>) => d.session ?? d.day;

/** The day, or the session's date and time. */
export const tallyWhen = (d: Pick<FretTally, 'at' | 'day'>, sessions: boolean) =>
  sessions ? new Date(d.at).toLocaleString([], { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : d.day;

export const fmtValue = (v: number, colorBy: ColorBy) => (colorBy === 'speed' ? `${Math.round(v)}` : `${Math.round(v * 100)}%`);

/** A box by the end of a day or session it was played in: its squares' mean, slowest and fastest; its tries then, and the first of them. */
export type BoxStats = { v: number; lo: number; hi: number; n: number; when: string; first: FretTally };

/** A box over time: its stats after each day or session it was played in, oldest first, and each of its squares' tallies. */
export type BoxTrend = { key: string; box: FretBox; points: BoxStats[]; squares: FretTally[][] };

const mean = (vs: number[]) => vs.reduce((s, v) => s + v, 0) / vs.length;
/** The value a share `q` of the way through a sorted list. */
function quantile(sorted: number[], q: number): number {
  const i = (sorted.length - 1) * q;
  const [a, b] = [sorted[Math.floor(i)], sorted[Math.ceil(i)]];
  return a + (b - a) * (i % 1);
}
const squareOf = (d: FretTally) => cellKey(d.string, d.fret);
const earliest = (list: FretTally[]) => list.reduce((a, b) => (b.at < a.at ? b : a));

function group<T>(list: readonly T[], keyOf: (x: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const x of list) {
    const k = keyOf(x);
    const l = map.get(k);
    if (l) l.push(x);
    else map.set(k, [x]);
  }
  return map;
}

/** Tallies grouped by day or session, oldest first. */
const buckets = (tallies: readonly FretTally[]) => [...group(tallies, bucketOf).values()].sort((a, b) => earliest(a).at - earliest(b).at);

/** Each box played in the range (`before`: how its squares stood when it began). */
export function boxTrends(tallies: readonly FretTally[], before: readonly FretTally[], colorBy: ColorBy, sessions: boolean): BoxTrend[] {
  const started = group(before.filter((d) => d.box), (d) => boxKey(d.box!));
  return [...group(tallies.filter((d) => d.box), (d) => boxKey(d.box!))]
    .map(([key, list]) => {
      // How every square of the box stands, those not played in a session as they were.
      const now = new Map((started.get(key) ?? []).map((d) => [squareOf(d), d]));
      const points = buckets(list).flatMap((bucket): BoxStats[] => {
        for (const d of bucket) now.set(squareOf(d), d);
        const vs = [...now.values()].flatMap((d) => tallyValue(d, colorBy) ?? []);
        if (!vs.length) return [];
        const first = earliest(bucket);
        return [
          {
            v: mean(vs),
            lo: Math.min(...vs),
            hi: Math.max(...vs),
            n: bucket.reduce((s, d) => s + d.n, 0),
            when: tallyWhen(first, sessions),
            first,
          },
        ];
      });
      const squares = [...group(list, squareOf).values()].map((l) => l.sort((a, b) => a.at - b.at));
      return { key, box: list[0].box!, points, squares };
    })
    .filter((b) => b.points.length);
}

/** A box's newest day or session with a value (null: none), as the chart's newest point shows it. */
export function latestBoxStats(
  tallies: readonly FretTally[],
  before: readonly FretTally[],
  box: FretBox,
  colorBy: ColorBy,
  sessions: boolean,
): BoxStats | null {
  const key = boxKey(box);
  const mine = (d: FretTally) => !!d.box && boxKey(d.box) === key;
  return boxTrends(tallies.filter(mine), before.filter(mine), colorBy, sessions)[0]?.points.at(-1) ?? null;
}

/** All the boxes together by the end of a day or session. */
export interface OverallPoint {
  /** The mean speed of every box ever played, one not played yet counting as 0. */
  v: number;
  /** The middle half of those boxes' squares, each of a box not played yet counting as 0. */
  lo: number;
  hi: number;
  /** The speed in just that day or session: the mean of the squares played (null: none timed). */
  played: number | null;
  /** The box played (null: several, in one day). */
  box: FretBox | null;
  n: number;
  when: string;
  first: FretTally;
}

/**
 * The boxes' speeds as one line. A box counts as 0 until its first session, so
 * learning a new one can only bring the line up.
 */
export function overallTrend(tallies: readonly FretTally[], before: readonly FretTally[], sessions: boolean): OverallPoint[] {
  const inBox = tallies.filter((d) => d.box);
  const boxes = new Map<string, Map<string, number>>();
  const put = (d: FretTally) => {
    const key = boxKey(d.box!);
    const squares = boxes.get(key) ?? new Map<string, number>();
    boxes.set(key, squares);
    const v = tallyValue(d, 'speed');
    if (v != null) squares.set(squareOf(d), v);
  };
  for (const d of before) if (d.box) put(d);
  /** Every box ever played, and how many squares it has. */
  const all = new Map([...before, ...inBox].flatMap((d) => (d.box ? [[boxKey(d.box), boxCells(d.box).length]] : [])));
  return buckets(inBox).map((bucket) => {
    bucket.forEach(put);
    const stand = [...all].map(([key, cells]) => {
      const squares = boxes.get(key);
      return squares?.size ? [...squares.values()] : new Array<number>(cells).fill(0);
    });
    const squares = stand.flat().sort((a, b) => a - b);
    const speeds = bucket.flatMap((d) => (d.timed && d.sumMs > 0 ? (60_000 * d.timed) / d.sumMs : []));
    const first = earliest(bucket);
    return {
      v: mean(stand.map(mean)),
      lo: quantile(squares, 0.25),
      hi: quantile(squares, 0.75),
      played: speeds.length ? mean(speeds) : null,
      box: new Set(bucket.map((d) => boxKey(d.box!))).size === 1 ? first.box : null,
      n: bucket.reduce((s, d) => s + d.n, 0),
      when: tallyWhen(first, sessions),
      first,
    };
  });
}

export const boxName = (b: FretBox) => {
  const frets = b.loFret === b.hiFret ? `fret ${b.loFret}` : `frets ${b.loFret}–${b.hiFret}`;
  return b.loString === b.hiString
    ? ai(`String ${b.loString} · ${frets}`)
    : ai(`Strings ${b.loString}–${b.hiString} · ${frets}`);
};
