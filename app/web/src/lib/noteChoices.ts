// The notes and intervals a drill can be limited to, as the pickers lay them out.

import { ai } from '../../../shared/ai';
import { INTERVAL_PRESETS, ROOT_FRETS, type IntervalPreset } from '../../../shared/intervals';
import { KEY_PAIRS, ROOTS, asShown } from '../../../shared/theory';
import { askedFrets, askedRoots, type RootPicks } from '../../../shared/types';

export const NATURALS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
/** Each black key's two names, and which white key it comes after. */
export const BLACK_KEYS: { after: number; sharp: string; flat: string }[] = [
  { after: 0, sharp: 'C#', flat: 'Db' },
  { after: 1, sharp: 'D#', flat: 'Eb' },
  { after: 3, sharp: 'F#', flat: 'Gb' },
  { after: 4, sharp: 'G#', flat: 'Ab' },
  { after: 5, sharp: 'A#', flat: 'Bb' },
];

/** Labels and order as on the Fretboard page. A symbol has its words in `title`. */
export const NOTE_PRESETS: { label: string; title?: string; roots: readonly string[] }[] = [
  { label: ai('All'), roots: ROOTS },
  { label: '♮', title: ai('Naturals'), roots: NATURALS },
  { label: '♭', title: ai('Flats'), roots: BLACK_KEYS.map((b) => b.flat) },
  { label: '♯', title: ai('Sharps'), roots: BLACK_KEYS.map((b) => b.sharp) },
];

// Two rows that wrap like the circle of fifths: sharp keys left to right, then
// flat keys back from F (under C) to F# (under B).
export const KEY_ROWS = [...KEY_PAIRS.slice(0, 6), ...KEY_PAIRS.slice(6).reverse()];

export const INTERVAL_PRESET_LABEL: Record<IntervalPreset, string> = { foundational: 'Foundational', core: 'Core', all: 'All' };

/** The preset these intervals are, if any. */
export function intervalPreset(intervals: readonly string[]): IntervalPreset | undefined {
  return (Object.keys(INTERVAL_PRESETS) as IntervalPreset[]).find((p) => sameSet(intervals, INTERVAL_PRESETS[p]));
}

export const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** `list` with `x` switched on or off, in the order of `all`. The last one stays on. */
export function toggled(list: readonly string[], x: string, all: readonly string[]): string[] {
  const has = list.includes(x);
  if (has && list.length === 1) return [...list];
  return all.filter((y) => (y === x ? !has : list.includes(y)));
}

function noteDetail(roots: string[]): string {
  if (roots.length === 1) return ai(`note ${asShown(roots[0])}`);
  const preset = NOTE_PRESETS.find((p) => sameSet(roots, p.roots));
  return ai(`${(preset?.title ?? preset?.label)?.toLowerCase() ?? roots.length} notes`);
}

function fretDetail(frets: number[]): string {
  if (frets.length === 1) return ai(`fret ${frets[0]}`);
  return frets.length === ROOT_FRETS.length ? ai('random frets') : ai(`random frets ${frets[0]}-${frets[frets.length - 1]}`);
}

/** Where a session's roots were, for its results. */
export const rootDetail = (c: RootPicks): string => (c.by === 'note' ? noteDetail(askedRoots(c)) : fretDetail(askedFrets(c)));
