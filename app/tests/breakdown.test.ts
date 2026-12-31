import { describe, expect, it } from 'vitest';
import { STANDARD_TUNING, type RoundSummary } from '../shared/fretboard';
import { statsByName, statsByNote } from '../web/src/lib/breakdown';

type Note = RoundSummary['history'][number];
const note = (name: string, ms: number, patch: Partial<Note> = {}): Note => ({ name, done: true, ms, interrupted: false, misses: [], ...patch });
const missed = { misses: [{ midi: 59, outside: false }] };

describe('statsByName', () => {
  it('counts each name apart, in the order given', () => {
    const history = [note('Bb', 2000), note('C', 500), note('A#', 1000), note('C', 1500, missed)];
    expect(statsByName(history, ['C', 'A#', 'Bb', 'B'])).toEqual([
      { name: 'C', perMinute: 60, accuracy: 50 },
      { name: 'A#', perMinute: 60, accuracy: 100 },
      { name: 'Bb', perMinute: 30, accuracy: 100 },
    ]);
  });

  it('leaves paused tries out of the speed, and unplayed notes out of everything', () => {
    const history = [note('C', 9000, { interrupted: true }), note('D', 1000), note('D', 0, { done: false, ...missed })];
    expect(statsByName(history, ['C', 'D'])).toEqual([
      { name: 'C', perMinute: null, accuracy: 100 },
      { name: 'D', perMinute: 60, accuracy: 100 },
    ]);
  });
});

describe('statsByNote', () => {
  const at = (string: number, fret: number) => ({ square: { string, fret } });
  const box = { loString: 1, hiString: 6, loFret: 5, hiFret: 8 };

  it('splits a note the box holds twice into its squares, from the lowest', () => {
    const history = [note('A', 1000, at(1, 5)), note('A', 2000, at(6, 5)), note('A', 1000, { ...at(6, 5), ...missed })];
    const [a, ...rest] = statsByNote(history, box, STANDARD_TUNING, { '6:5/A': 45 });
    expect(rest).toEqual([]);
    expect(a).toMatchObject({ name: 'A', split: true, accuracy: 67 });
    expect(a.squares).toEqual([
      { cell: { string: 6, fret: 5, midi: 45 }, perMinute: 40, accuracy: 50, average: 45 },
      { cell: { string: 1, fret: 5, midi: 69 }, perMinute: 60, accuracy: 100, average: null },
    ]);
  });

  it('keeps a note on one square whole, each name with its own average', () => {
    const history = [note('Bb', 1000, at(6, 6)), note('A#', 1000, at(6, 6))];
    const notes = statsByNote(history, { ...box, loString: 6 }, STANDARD_TUNING, { '6:6/Bb': 30, '6:6/A#': 50 });
    expect(notes.map((n) => [n.name, n.split, n.squares.map((s) => s.average)])).toEqual([
      ['A#', false, [50]],
      ['Bb', false, [30]],
    ]);
  });

  it('goes by string in the All box, where strings share pitches', () => {
    const all = { loString: 1, hiString: 6, loFret: 0, hiFret: 11 };
    const history = [note('E', 1000, at(1, 0)), note('E', 1000, at(2, 5)), note('E', 1000, at(5, 7))];
    expect(statsByNote(history, all, STANDARD_TUNING, {})[0].squares.map((s) => s.cell.string)).toEqual([5, 2, 1]);
  });
});
