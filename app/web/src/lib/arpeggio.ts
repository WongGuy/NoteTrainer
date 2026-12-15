// A 1-3-5-1 major arpeggio the player can pick to start a drill, hands on the
// guitar. Notes must come in order, each higher than the one before (so the
// last 1 is at least an octave above the first). Any octave, any string.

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
  /** How many steps have been played so far (0..4). */
  step = 0;
  private lastMidi = -Infinity;

  constructor(readonly target: Arpeggio) {}

  /** Feed one detected note (MIDI). Returns true when the arpeggio is complete. */
  onNote(midi: number): boolean {
    const m = Math.round(midi);
    const pc = mod12(m);
    if (this.step > 0 && this.step < STEPS.length && pc === this.target.pcs[this.step] && m > this.lastMidi) {
      this.step++;
    } else if (pc === this.target.pcs[0]) {
      // A root (repeated, or out of place) starts the arpeggio over from here.
      this.step = 1;
    } else {
      this.step = 0;
    }
    this.lastMidi = m;
    if (this.step === STEPS.length) {
      this.step = 0;
      return true;
    }
    return false;
  }

  reset() {
    this.step = 0;
    this.lastMidi = -Infinity;
  }
}
