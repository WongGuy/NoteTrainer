// A box's numbers over time on the Stats page, shared by the trend chart and
// the board's tooltip so both show the same thing.

import { ai } from '../../../shared/ai';
import { boxKey, type FretBox } from '../../../shared/fretboard';
import type { ColorBy, FretTally } from '../../../shared/types';

/** A tally's value: notes per minute, or the share of tries with no wrong note. */
export const tallyValue = (d: FretTally, colorBy: ColorBy) =>
  colorBy === 'speed' ? (d.timed && d.sumMs > 0 ? (60_000 * d.timed) / d.sumMs : null) : 1 - d.missed / d.n;

/** The session or day a tally belongs to. */
export const bucketOf = (d: FretTally) => d.session ?? d.day;

/** The day, or the session's date and time. */
export const tallyWhen = (d: FretTally, sessions: boolean) =>
  sessions ? new Date(d.at).toLocaleString([], { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : d.day;

export const fmtValue = (v: number, colorBy: ColorBy) => (colorBy === 'speed' ? `${Math.round(v)}` : `${Math.round(v * 100)}%`);

/** A box on one day or in one session: its squares' mean, slowest and fastest, and its first tally. */
export type BoxStats = { v: number; lo: number; hi: number; n: number; when: string; first: FretTally };

/** One box's tallies from one day or session (null: none has a value). */
export function bucketStats(bucket: FretTally[], colorBy: ColorBy, sessions: boolean): BoxStats | null {
  const vs = bucket.flatMap((d) => tallyValue(d, colorBy) ?? []);
  if (!vs.length) return null;
  const first = bucket.reduce((a, b) => (b.at < a.at ? b : a));
  return {
    v: vs.reduce((s, v) => s + v, 0) / vs.length,
    lo: Math.min(...vs),
    hi: Math.max(...vs),
    n: bucket.reduce((s, d) => s + d.n, 0),
    when: tallyWhen(first, sessions),
    first,
  };
}

/** A box's newest day or session with a value (null: none), as the chart's newest point shows it. */
export function latestBoxStats(tallies: FretTally[], box: FretBox, colorBy: ColorBy, sessions: boolean): BoxStats | null {
  const key = boxKey(box);
  const buckets = new Map<string, FretTally[]>();
  for (const d of tallies) {
    if (!d.box || boxKey(d.box) !== key) continue;
    const l = buckets.get(bucketOf(d));
    if (l) l.push(d);
    else buckets.set(bucketOf(d), [d]);
  }
  let latest: BoxStats | null = null;
  for (const bucket of buckets.values()) {
    const s = bucketStats(bucket, colorBy, sessions);
    if (s && (!latest || s.first.at > latest.first.at)) latest = s;
  }
  return latest;
}

export const boxName = (b: FretBox) => {
  const frets = b.loFret === b.hiFret ? ai(`fret ${b.loFret}`) : ai(`frets ${b.loFret}–${b.hiFret}`);
  return b.loString === b.hiString
    ? ai(`String ${b.loString} · ${frets}`)
    : ai(`Strings ${b.loString}–${b.hiString} · ${frets}`);
};
