// Labels shown in more than one place, stored once.

import { ai } from '../../../shared/ai';
import type { BoxShape } from '../../../shared/fretboard';
import type { ColorBy } from '../../../shared/types';

export const PAGE_LABEL = {
  fretboard: 'Fretboard',
  intervals: 'Intervals',
  'chord-tones': 'Chord Tones',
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

/** A square, or a box, with no tries in what is shown. */
export const NO_TRIES = 'No tries yet';
