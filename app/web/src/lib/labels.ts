// Labels shown in more than one place, stored once.

import { ai } from '../../../shared/ai';
import type { ChordPack } from '../../../shared/chordShapes';
import type { BoxShape } from '../../../shared/fretboard';
import type { ChartAsk } from './charts.svelte';
import type { ColorBy, IntervalBy, ToneOrder } from '../../../shared/types';

export const PAGE_LABEL = {
  fretboard: 'Fretboard',
  intervals: 'Intervals',
  chords: 'Chords',
  chart: 'Chart',
  settings: 'Settings',
} as const;

export const TUNER_LABEL = 'Tuner';

export const AUDIO_LABEL = {
  notSetUp: 'Audio not set up.',
  configure: 'Configure Audio',
  start: 'Start Audio',
  starting: 'Starting audio...',
} as const;

export const SHAPE_LABEL: Record<BoxShape, string> = { '12x1': '12x1', '4x3': '4x3', all: 'All', custom: 'Custom' };

/** The right note in the wrong octave, where the very pitch counts. */
export const OCTAVE_LABEL = {
  wrong: ai('wrong octave'),
  count: ai('in wrong octave'),
  counts: ai('right / wrong note / right note in wrong octave'),
} as const;

export const COLOR_LABEL: Record<ColorBy, string> = { speed: 'Speed', accuracy: 'Accuracy' };

export const ROOT_BY_LABEL: Record<IntervalBy, string> = { fret: 'Fret', note: 'Note' };

/** The packs, the first three as the user named them. */
export const PACK_LABEL: Record<ChordPack, string> = { basic: 'Basic', shell: 'Shell', extension: 'Extension', altered: ai('Altered') };

/** What a chart asks of each chord. */
export const CHART_ASK_LABEL: Record<ChartAsk, string> = { intervals: PAGE_LABEL.intervals, chords: PAGE_LABEL.chords };

/** Order a chord's tones are asked in. */
export const ORDER_LABEL: Record<ToneOrder, string> = { ascending: 'Ascending', descending: 'Descending', random: 'Random' };

/** A square, or a box, with no tries in what is shown. */
export const NO_TRIES = 'No tries yet';
