// The notes and intervals a drill can be limited to, as the pickers lay them out.

import { ai } from '../../../shared/ai';
import { INTERVAL_PRESETS, type IntervalPreset } from '../../../shared/intervals';
import { KEY_PAIRS, ROOTS } from '../../../shared/theory';

export const NATURALS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
/** Each black key's two names, and which white key it comes after. */
export const BLACK_KEYS: { after: number; sharp: string; flat: string }[] = [
  { after: 0, sharp: 'C#', flat: 'Db' },
  { after: 1, sharp: 'D#', flat: 'Eb' },
  { after: 3, sharp: 'F#', flat: 'Gb' },
  { after: 4, sharp: 'G#', flat: 'Ab' },
  { after: 5, sharp: 'A#', flat: 'Bb' },
];

export const NOTE_PRESETS: { label: string; roots: readonly string[] }[] = [
  { label: ai('All'), roots: ROOTS },
  { label: ai('Naturals'), roots: NATURALS },
  { label: ai('Sharps'), roots: BLACK_KEYS.map((b) => b.sharp) },
  { label: ai('Flats'), roots: BLACK_KEYS.map((b) => b.flat) },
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
