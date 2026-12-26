// A 1-3-5-1 major arpeggio the player can pick to start or resume a drill, hands on the
// guitar. The notes may come in any order; the two 1s must be different octaves.
// Any octave, any string.

import { mod12, spellInterval, targetPc, type Root } from '../../../shared/theory';

const STEPS = ['1', '3', '5', '1'] as const;

export interface Arpeggio {
  root: Root;
  /** Spelled notes, e.g. ["Db", "F", "Ab", "Db"]. */
  notes: string[];
  /** Pitch class of each step. */
  pcs: number[];
}

export function arpeggio(root: Root): Arpeggio {
  return {
    root,
    notes: STEPS.map((s) => spellInterval(root, s)),
    pcs: STEPS.map((s) => targetPc(root, s)),
  };
}

/** Follows played notes and says when the whole arpeggio has been played. */
export class ArpeggioMatcher {
  /** Which of the arpeggio's notes have been played so far, by position in `target.notes`. */
  played: boolean[] = STEPS.map(() => false);
  /** The MIDI note that filled each position (to keep the two 1s in different octaves). */
  private midis: (number | null)[] = STEPS.map(() => null);

  constructor(readonly target: Arpeggio) {}

  /** How many of the notes have been played so far (0..4). */
  get step(): number {
    return this.played.filter(Boolean).length;
  }

  /**
   * Feed one detected note (MIDI). Returns true when the arpeggio is complete.
   * A note outside the arpeggio starts over; one already played is ignored.
   */
  onNote(midi: number): boolean {
    const m = Math.round(midi);
    const pc = mod12(m);
    if (!this.target.pcs.includes(pc)) {
      this.reset();
      return false;
    }
    const sameOctave = this.midis.some((x, i) => x === m && this.target.pcs[i] === pc);
    const free = this.target.pcs.findIndex((p, i) => p === pc && !this.played[i]);
    if (free >= 0 && !sameOctave) {
      this.played[free] = true;
      this.midis[free] = m;
    }
    if (this.played.every(Boolean)) {
      this.reset();
      return true;
    }
    return false;
  }

  reset() {
    this.played = STEPS.map(() => false);
    this.midis = STEPS.map(() => null);
  }
}
