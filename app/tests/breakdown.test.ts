import { describe, expect, it } from 'vitest';
import type { RoundSummary } from '../shared/fretboard';
import { statsByName } from '../web/src/lib/breakdown';

type Note = RoundSummary['history'][number];
const note = (name: string, ms: number, patch: Partial<Note> = {}): Note => ({ name, done: true, ms, interrupted: false, misses: [], ...patch });
const missed = { misses: [{ midi: 59, outside: false }] };

describe('statsByName', () => {
  it('counts each name apart, in the order given', () => {
    const history = [note('Bb', 2000), note('C', 500), note('A#', 1000), note('C', 1500, missed)];
    expect(statsByName(history, ['C', 'A#', 'Bb', 'B'])).toEqual([
      { name: 'C', tries: 2, clean: 1, perMinute: 60, accuracy: 50 },
      { name: 'A#', tries: 1, clean: 1, perMinute: 60, accuracy: 100 },
      { name: 'Bb', tries: 1, clean: 1, perMinute: 30, accuracy: 100 },
    ]);
  });

  it('leaves paused tries out of the speed, and unplayed notes out of everything', () => {
    const history = [note('C', 9000, { interrupted: true }), note('D', 1000), note('D', 0, { done: false, ...missed })];
    expect(statsByName(history, ['C', 'D'])).toEqual([
      { name: 'C', tries: 1, clean: 1, perMinute: null, accuracy: 100 },
      { name: 'D', tries: 1, clean: 1, perMinute: 60, accuracy: 100 },
    ]);
  });
});
