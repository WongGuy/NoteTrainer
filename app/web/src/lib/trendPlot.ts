// Where things go in the Stats page's two fretboard charts, one above the other:
// the same size, scales and dates, so a session is at the same place in both.
// Sessions (or days played) are evenly spaced, dated where each day (week,
// month) starts, with a line between days.

import type { FretTally } from '../../../shared/types';
import { bucketOf } from './fretTrend';

export const W = 720;
export const H = 260;
export const M = { top: 12, right: 34, bottom: 26, left: 40 };

const DAY = 86_400_000;

/** One session or day: its evenly spaced place along the bottom is its index. */
export interface Slot {
  key: string;
  at: number;
  /** Its local date, as whole days since 1970. */
  day: number;
}

/** A tally's local date, as whole days since 1970. */
function dayOf(d: FretTally): number {
  if (!d.session) return Math.round(Date.parse(d.day) / DAY);
  const t = new Date(d.at);
  return Math.round(Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) / DAY);
}

/** Every session (or day) a box was played in, oldest first. */
export function trendSlots(tallies: readonly FretTally[]): Slot[] {
  const first = new Map<string, FretTally>();
  for (const d of tallies) {
    if (!d.box) continue;
    const f = first.get(bucketOf(d));
    if (!f || d.at < f.at) first.set(bucketOf(d), d);
  }
  return [...first].map(([key, d]) => ({ key, at: d.at, day: dayOf(d) })).sort((a, b) => a.at - b.at);
}

/**
 * The top of the scale: four of the smallest round step (1, 1.5, 2, 2.5, 3, 4,
 * 5, 6, 8 times a power of ten, kept whole) that reaches `v`. 101 → 120.
 */
function niceCeil(v: number): number {
  const quarter = v / 4;
  const p = 10 ** Math.floor(Math.log10(quarter));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) {
    const step = m * p;
    if (step >= quarter && Number.isInteger(step)) return 4 * step;
  }
  return 40 * p;
}

/** The scales of a chart with `count` places along the bottom and values up to `max`. */
export function scales(count: number, max: number) {
  const top = niceCeil(Math.max(1, max));
  /** The left edge of place i (a fraction allowed); a point sits in the middle of its place. */
  const edge = (i: number) => M.left + (i / Math.max(1, count)) * (W - M.left - M.right);
  const x = (i: number) => edge(i + 0.5);
  const y = (v: number) => M.top + (1 - v / top) * (H - M.top - M.bottom);
  const path = (ps: readonly { t: number; v: number }[]) =>
    ps.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  /** The shading between each point's `lo` and `hi`: along the highs, then back along the lows. */
  const band = (ps: readonly { t: number; lo: number; hi: number }[]) =>
    `${path(ps.map((p) => ({ t: p.t, v: p.hi })))} ${path([...ps].reverse().map((p) => ({ t: p.t, v: p.lo }))).replace('M', 'L')} Z`;
  return { edge, x, y, path, band, ticks: [0, 0.25, 0.5, 0.75, 1].map((f) => f * top) };
}
export type Scales = ReturnType<typeof scales>;

/**
 * The dates along the bottom, at the first place of each day played, and a
 * line between days (stronger where days were skipped). With more than eight
 * days, weeks (from Monday) instead; with more than eight weeks, months.
 */
export function dateAxis(slots: readonly Slot[], { edge, x }: Scales) {
  const week = (day: number) => Math.floor((day + 3) / 7); // 1970-01-01 was a Thursday
  const month = (day: number) => {
    const d = new Date(day * DAY);
    return d.getUTCFullYear() * 12 + d.getUTCMonth();
  };
  const count = (f: (day: number) => number) => new Set(slots.map((s) => f(s.day))).size;
  const period = count((d) => d) <= 8 ? (d: number) => d : count(week) <= 8 ? week : month;
  const labels: { x: number; label: string }[] = [];
  const lines: { x: number; gap: boolean }[] = [];
  let prev: number | null = null;
  slots.forEach((s, i) => {
    const p = period(s.day);
    if (p === prev) return;
    if (prev != null) lines.push({ x: edge(i), gap: p - prev > 1 });
    prev = p;
    // Labels closer than this would run into each other.
    if (labels.length && x(i) - labels[labels.length - 1].x < 44) return;
    const d = new Date(s.day * DAY);
    labels.push({ x: x(i), label: `${d.getUTCMonth() + 1}/${d.getUTCDate()}` });
  });
  return { labels, lines };
}

/**
 * What is under the pointer: the nearest point of a box's line, or of a line of
 * one of the selected box's squares, within reach (null: neither). While a box
 * is selected, no other box counts.
 */
export function under<P, S, B extends { points: readonly P[]; squares: readonly (readonly S[])[] }>(
  boxes: readonly B[],
  selected: B | null,
  distance: (p: P | S) => number,
  reach = 24,
): { box: B; point: P; square: null } | { box: null; point: null; square: S } | null {
  let best: ReturnType<typeof under<P, S, B>> = null;
  let bestD = reach;
  for (const box of selected ? [selected] : boxes)
    for (const point of box.points) {
      const d = distance(point);
      if (d < bestD) [best, bestD] = [{ box, point, square: null }, d];
    }
  // A square's point often sits right on its box's: it has to be clearly nearer.
  const lead = best ? 4 : 0;
  for (const line of selected?.squares ?? [])
    for (const square of line) {
      const d = distance(square) + lead;
      if (d < bestD) [best, bestD] = [{ box: null, point: null, square }, d];
    }
  return best;
}
