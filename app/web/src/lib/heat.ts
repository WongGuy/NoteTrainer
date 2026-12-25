// What a heatmap square's color stands for, shared by the Fretboard's squares and
// the Stats page's interval shapes. The colors themselves are the theme's (themes.ts).

import type { CellStats } from '../../../shared/fretboard';
import type { ColorBy } from '../../../shared/types';

/**
 * A square with fewer than FILL_TRIES tries is filled faintly: its color
 * is only a first guess. Faint fills stay dark enough for white text.
 */
export const FAINT_OPACITY = 0.35;

/**
 * The legend's ticks, worst to best, evenly spaced along the gradient. A
 * square sits between the two ticks its value falls between; past the ends
 * it takes the end color.
 */
export const HEAT_TICKS: Record<ColorBy, { ticks: number[]; unit: string }> = {
  speed: { ticks: [20, 30, 40, 50, 60, 80], unit: '' },
  accuracy: { ticks: [50, 70, 80, 90, 95, 100], unit: '%' },
};

function place(v: number, ticks: number[]): number {
  const last = ticks.length - 1;
  if (v <= ticks[0]) return 0;
  if (v >= ticks[last]) return 1;
  const i = ticks.findIndex((t) => v < t) - 1;
  return (i + (v - ticks[i]) / (ticks[i + 1] - ticks[i])) / last;
}

/** What the color shows: notes per minute, or accuracy in percent (null: no tries, or none timed). */
export function heatValue(st: CellStats | undefined, colorBy: ColorBy): number | null {
  if (!st || st.n === 0) return null;
  if (colorBy === 'accuracy') return 100 * (1 - st.errorRate);
  return st.meanMs == null ? null : 60000 / st.meanMs;
}

/** The square's point on the gradient, 0 (worst) to 1 (best); null with no tries. */
export function heatPos(st: CellStats | undefined, colorBy: ColorBy): number | null {
  const v = heatValue(st, colorBy);
  return v == null ? null : place(v, HEAT_TICKS[colorBy].ticks);
}

/** Notes per minute from the average time per note, as a whole number. */
export const npm = (ms: number | null) => (ms == null || ms <= 0 ? '–' : `${Math.round(60000 / ms)}`);
/** Accuracy (100% best) from the error rate. */
export const acc = (errorRate: number) => `${Math.round((1 - errorRate) * 100)}%`;
