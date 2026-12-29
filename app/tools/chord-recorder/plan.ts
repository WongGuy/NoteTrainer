// Which chords a session asks for, and when one has been played.

import { CHORD_PACKS, drawVoicing, packShapes, type Voicing } from '../../shared/chordShapes';
import type { Style } from './types';

export interface Ask {
  style: Style;
  voicing: Voicing;
  /** Strings in the order to play them. */
  order: number[];
}

/** Root frets asked for. */
const FRETS = Array.from({ length: 12 }, (_, i) => i + 1);
/** Of every ten chords, how many are played each way: mostly as in the drill. */
const SHARE: [Style, number][] = [
  ['one', 0.6],
  ['roll', 0.2],
  ['strum', 0.2],
];

function shuffled<T>(list: readonly T[], rng: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Low to high, high to low, or neither, a third each. */
function noteOrder(strings: number[], rng: () => number): number[] {
  const kind = Math.floor(rng() * 3);
  if (kind === 0) return strings;
  const down = [...strings].reverse();
  if (kind === 1) return down;
  for (;;) {
    const mixed = shuffled(strings, rng);
    if (mixed.join() !== strings.join() && mixed.join() !== down.join()) return mixed;
  }
}

/** `count` chords, those recorded least (`recorded`: takes by shape id) first, grouped by how they are played. */
export function makePlan(count: number, recorded: Record<string, number>, tuning: readonly number[], rng: () => number = Math.random): Ask[] {
  const all = shuffled(CHORD_PACKS.flatMap(packShapes), rng).sort((a, b) => (recorded[a.id] ?? 0) - (recorded[b.id] ?? 0));
  // More than there are shapes: from the top again.
  const shapes = shuffled(Array.from({ length: count }, (_, i) => all[i % all.length]), rng);
  const styles = SHARE.flatMap(([style, share]) => Array<Style>(Math.round(count * share)).fill(style)).slice(0, count);
  while (styles.length < count) styles.unshift('one');
  let last: Voicing | null = null;
  return shapes.map((shape, i) => {
    const style = styles[i];
    last = drawVoicing(shape, { by: 'fret', frets: FRETS }, tuning, last, rng);
    const strings = last.notes.map((n) => n.string);
    return { style, voicing: last, order: style === 'one' ? noteOrder(strings, rng) : strings };
  });
}

/** No pick for this long means the chord is over, ms: once every note was heard, or with some missing. */
const QUIET = { all: 1500, some: 3000 };
/** A pick is at least this far above the input's noise, dB. */
const ABOVE_NOISE = 15;
/** A pick raises the level by this much, dB. One string over others still ringing adds little; a chord a lot. */
const RISE = { one: 1, roll: 4, strum: 4 };

/**
 * Tells when a chord has been played, so the next one can be shown hands-free. Only
 * that: what is heard here is not saved, as it comes from the detector to be replaced.
 */
export class Listener {
  private last = -Infinity;
  picks = 0;

  constructor(
    private style: Style,
    private notes: number,
    private noiseDb: number,
  ) {}

  /** The detector heard a pick: the level just before it, and the highest just after. */
  pick(atMs: number, beforeDb: number, peakDb: number) {
    if (peakDb < this.noiseDb + ABOVE_NOISE) return;
    // Hand noise doesn't start a chord, but does mean the player isn't done.
    if (this.picks) this.last = atMs;
    if (peakDb - beforeDb < RISE[this.style]) return;
    this.picks++;
    this.last = atMs;
  }

  done(nowMs: number): boolean {
    const all = this.style === 'one' ? this.notes : 1;
    if (this.picks < all / 2) return false;
    return nowMs - this.last >= (this.picks >= all ? QUIET.all : QUIET.some);
  }
}
