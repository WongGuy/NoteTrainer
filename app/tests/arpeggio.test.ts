import { describe, expect, it } from 'vitest';
import { ArpeggioMatcher, arpeggio } from '../web/src/lib/arpeggio';

const play = (m: ArpeggioMatcher, notes: number[]) => notes.map((n) => m.onNote(n));

describe('arpeggio', () => {
  it('spells 1 3 5 1 for the root', () => {
    expect(arpeggio('C').notes).toEqual(['C', 'E', 'G', 'C']);
    expect(arpeggio('Db').notes).toEqual(['Db', 'F', 'Ab', 'Db']);
    expect(arpeggio('F#').notes).toEqual(['F#', 'A#', 'C#', 'F#']);
    expect(arpeggio('A').pcs).toEqual([9, 1, 4, 9]);
  });
});

describe('ArpeggioMatcher', () => {
  it('completes on an ascending 1 3 5 1 in any octave', () => {
    expect(play(new ArpeggioMatcher(arpeggio('C')), [48, 52, 55, 60])).toEqual([false, false, false, true]);
    expect(play(new ArpeggioMatcher(arpeggio('C')), [60, 64, 67, 72])).toEqual([false, false, false, true]);
    // Wider voicing still ascends: C3 E4 G4 C5.
    expect(play(new ArpeggioMatcher(arpeggio('C')), [48, 64, 67, 72]).at(-1)).toBe(true);
  });

  it('needs the notes to ascend', () => {
    const m = new ArpeggioMatcher(arpeggio('C'));
    expect(play(m, [60, 52, 55, 60]).some(Boolean)).toBe(false);
    // Last 1 at the same pitch as the first is not an arpeggio.
    expect(play(new ArpeggioMatcher(arpeggio('C')), [60, 64, 67, 60]).some(Boolean)).toBe(false);
  });

  it('starts over on a wrong note, and a root restarts from step 1', () => {
    const m = new ArpeggioMatcher(arpeggio('E'));
    expect(play(m, [40, 44, 46]).some(Boolean)).toBe(false); // E G# A#: wrong 5
    expect(m.step).toBe(0);
    expect(play(m, [40, 40, 44, 47, 52]).at(-1)).toBe(true); // repeated root is fine
  });

  it('a 1 that does not ascend begins a new attempt', () => {
    const m = new ArpeggioMatcher(arpeggio('G'));
    expect(play(m, [55, 59, 62, 43])).toEqual([false, false, false, false]);
    expect(m.step).toBe(1);
    expect(play(m, [47, 50, 55]).at(-1)).toBe(true);
  });

  it('reads detected pitches to the nearest note', () => {
    expect(play(new ArpeggioMatcher(arpeggio('A')), [45.2, 48.8, 52.1, 56.9]).at(-1)).toBe(true);
  });
});
