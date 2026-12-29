// A session is tied to its instrument, so the instrument stays put until it ends.

import { ai } from '../../../shared/ai';
import { fret } from './fretboard.svelte';
import { charts } from './charts.svelte';
import { chords } from './chords.svelte';
import { drill } from './intervals.svelte';

/** Why the instrument can't be changed now; undefined when it can. */
export function instrumentLock(): string | undefined {
  if (fret.phase === 'running') return 'Locked until fretboard session is ended';
  if (drill.phase === 'running') return ai('Locked until intervals session is ended');
  if (chords.phase === 'running') return ai('Locked until chords session is ended');
  if (charts.phase === 'running') return ai('Locked until chart session is ended');
  return undefined;
}
