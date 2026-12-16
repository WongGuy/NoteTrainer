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
  it('completes on 1 3 5 1 in any octave', () => {
    expect(play(new ArpeggioMatcher(arpeggio('C')), [48, 52, 55, 60])).toEqual([false, false, false, true]);
    expect(play(new ArpeggioMatcher(arpeggio('C')), [60, 64, 67, 72])).toEqual([false, false, false, true]);
    expect(play(new ArpeggioMatcher(arpeggio('C')), [48, 64, 67, 72]).at(-1)).toBe(true);
  });

  it('takes the notes in any order', () => {
    expect(play(new ArpeggioMatcher(arpeggio('C')), [60, 52, 55, 72])).toEqual([false, false, false, true]);
    expect(play(new ArpeggioMatcher(arpeggio('C')), [67, 72, 64, 48]).at(-1)).toBe(true);
    expect(play(new ArpeggioMatcher(arpeggio('C')), [72, 60, 55, 52]).at(-1)).toBe(true);
  });

  it('needs the two 1s in different octaves', () => {
    expect(play(new ArpeggioMatcher(arpeggio('C')), [60, 64, 67, 60]).some(Boolean)).toBe(false);
  });

  it('starts over on a note outside the arpeggio, and ignores repeats', () => {
    const m = new ArpeggioMatcher(arpeggio('E'));
    expect(play(m, [40, 44, 46]).some(Boolean)).toBe(false); // E G# A#: A# is not in it
    expect(m.step).toBe(0);
    expect(play(m, [40, 40, 44, 44, 47, 52]).at(-1)).toBe(true); // repeats change nothing
  });

  it('tracks which notes have been played', () => {
    const m = new ArpeggioMatcher(arpeggio('G'));
    play(m, [62, 55]);
    expect(m.played).toEqual([true, false, true, false]);
    expect(m.step).toBe(2);
  });

  it('reads detected pitches to the nearest note', () => {
    expect(play(new ArpeggioMatcher(arpeggio('A')), [45.2, 48.8, 52.1, 56.9]).at(-1)).toBe(true);
  });
});
