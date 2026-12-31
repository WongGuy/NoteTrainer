// A round's speed and accuracy for each thing it asked (a note, an interval, a kind of chord).

import type { RoundSummary } from '../../../shared/fretboard';

export interface NameStats {
  name: string;
  /** Times it was asked and played in the end. */
  tries: number;
  /** Tries played right the first time. */
  clean: number;
  /** From the mean answer time; null when every try was paused in the middle. */
  perMinute: number | null;
  /** Share of tries played right the first time, in whole percent. */
  accuracy: number;
}

/** Stats for each of `names` the round asked, in that order. */
export function statsByName(history: RoundSummary['history'], names: readonly string[]): NameStats[] {
  return names.flatMap((name) => {
    const tries = history.filter((n) => n.done && n.name === name);
    if (!tries.length) return [];
    const times = tries.filter((n) => !n.interrupted && n.ms != null).map((n) => n.ms!);
    const mean = times.reduce((s, ms) => s + ms, 0) / times.length;
    const clean = tries.filter((n) => !n.misses.length).length;
    return {
      name,
      tries: tries.length,
      clean,
      perMinute: mean > 0 ? Math.round(60_000 / mean) : null,
      accuracy: Math.round((100 * clean) / tries.length),
    };
  });
}
