// The instruments the app knows: tuning, default board, and the detection
// settings that differ from the detector's own defaults (tuned for guitar).
// Strings count from the highest (1), so a 5-string bass can be added later
// without renumbering the G, D, A and E strings.

import { STANDARD_TUNING, type FretBox } from './fretboard';
import { SHARP_NAMES, mod12 } from './theory';

export const INSTRUMENT_IDS = ['guitar', 'bass'] as const;
export type InstrumentId = (typeof INSTRUMENT_IDS)[number];

export function isInstrumentId(v: unknown): v is InstrumentId {
  return typeof v === 'string' && (INSTRUMENT_IDS as readonly string[]).includes(v);
}

export interface Instrument {
  id: InstrumentId;
  /** Open-string MIDI pitches from the lowest string up. */
  tuning: readonly number[];
  /** The practice box until the user moves it. */
  defaultBox: FretBox;
  /** Frets drawn until the user picks a number. */
  defaultFrets: number;
  /** Detection defaults that differ from the detector's (keys as in the web app's DetectorParams). */
  params: Readonly<Record<string, number>>;
}

/** Bass open strings: E1 A1 D2 G2. */
export const BASS_TUNING: readonly number[] = [28, 33, 38, 43];

export const INSTRUMENTS: Record<InstrumentId, Instrument> = {
  guitar: {
    id: 'guitar',
    tuning: STANDARD_TUNING,
    // Frets 5-8 on all six strings: the largest box with no repeated pitch in standard tuning.
    defaultBox: { loString: 1, hiString: 6, loFret: 5, hiFret: 8 },
    defaultFrets: 22,
    params: {},
  },
  bass: {
    id: 'bass',
    tuning: BASS_TUNING,
    // Frets 5-9 on all four strings: the largest box with no repeated pitch (the strings
    // are all a fourth apart), and the smallest that holds all twelve notes.
    defaultBox: { loString: 1, hiString: 4, loFret: 5, hiFret: 9 },
    defaultFrets: 20,
    // Low E is 41.2 Hz (drop D 36.7 Hz); the 24th fret on G is 392 Hz. A low top
    // end also leaves fewer octave-up mistakes to make.
    params: { minFreqHz: 35, maxFreqHz: 500 },
  },
};

/** Both, until the user turns one off. */
export const DEFAULT_INSTRUMENTS: readonly InstrumentId[] = INSTRUMENT_IDS;

/** A saved list of played instruments: at least one, no repeats, in INSTRUMENT_IDS order. */
export function isInstrumentList(v: unknown): v is InstrumentId[] {
  return Array.isArray(v) && v.length >= 1 && v.every(isInstrumentId) && new Set(v).size === v.length;
}

/** The instruments a user plays, from their saved list (missing or bad = both). */
export function playedInstruments(saved: unknown): InstrumentId[] {
  if (!isInstrumentList(saved)) return [...DEFAULT_INSTRUMENTS];
  return INSTRUMENT_IDS.filter((id) => saved.includes(id));
}

/** The instrument in use: the saved choice if it is one the user plays, else the first they play. */
export function activeInstrument(saved: unknown, played: readonly InstrumentId[]): InstrumentId {
  return isInstrumentId(saved) && played.includes(saved) ? saved : played[0];
}

/**
 * Open-string names from string 1 (highest) down, as players write them: the
 * top string is lowercase when a lower string has the same name (guitar's e).
 */
export function stringNames(tuning: readonly number[]): string[] {
  const names = [...tuning].reverse().map((m) => SHARP_NAMES[mod12(m)]);
  if (names.indexOf(names[0], 1) > 0) names[0] = names[0].toLowerCase();
  return names;
}
