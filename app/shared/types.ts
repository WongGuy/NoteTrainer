// Records exchanged between the web app and the Worker.

import { DEFAULT_BOX, DEFAULT_FRETS, isFretBox, isFretCount, isSavedSpelling, type FretBox, type FretTry, type Spelling } from './fretboard';

/** Which drill a record comes from. Records made before the fretboard drill have none: chord tones. */
export const DRILL_MODES = ['chords', 'fretboard'] as const;
export type DrillMode = (typeof DRILL_MODES)[number];

export function isDrillMode(v: unknown): v is DrillMode {
  return typeof v === 'string' && (DRILL_MODES as readonly string[]).includes(v);
}

/** Order a root's tones are asked in: as listed (INTERVALS order), reversed, or shuffled per root. */
export const TONE_ORDERS = ['ascending', 'descending', 'random'] as const;
export type ToneOrder = (typeof TONE_ORDERS)[number];

export function isToneOrder(v: unknown): v is ToneOrder {
  return typeof v === 'string' && (TONE_ORDERS as readonly string[]).includes(v);
}

/** What is being drilled. */
export interface DrillConfig {
  roots: string[];
  /** The chosen tones, kept in INTERVALS order. */
  intervals: string[];
  /** Added later: missing means ascending. */
  order?: ToneOrder;
}

/** What the fretboard square colors show. */
export const COLOR_BY = ['speed', 'accuracy'] as const;
export type ColorBy = (typeof COLOR_BY)[number];

/** Fretboard drill choices. */
export interface FretboardConfig {
  box: FretBox;
  /** Which notes are asked, and how black keys are named (saved before naturals-only as 'both' for 'all': see toSpelling). */
  spelling: Spelling;
  colorBy: ColorBy;
  /** Print note names on the squares (never during a round). */
  showNames: boolean;
  /** How long a round lasts. Added later: missing means one minute (see roundLength). */
  length?: RoundLength;
  /** Frets drawn on the board. Added later: missing means DEFAULT_FRETS (see fretCount). */
  frets?: number;
  /** Split black-key squares into a sharp half and a flat half, each with its own stats. Added later: missing means off. */
  splitSpellings?: boolean;
}

export function fretCount(c: FretboardConfig): number {
  return isFretCount(c.frets) ? c.frets : DEFAULT_FRETS;
}

/** Round lengths in minutes, or endless (no timer). */
export const ROUND_LENGTHS = [1, 3, 5, 'endless'] as const;
export type RoundLength = (typeof ROUND_LENGTHS)[number];

export function isRoundLength(v: unknown): v is RoundLength {
  return (ROUND_LENGTHS as readonly unknown[]).includes(v);
}

export function roundLength(c: FretboardConfig): RoundLength {
  return isRoundLength(c.length) ? c.length : 1;
}

export const DEFAULT_FRETBOARD: FretboardConfig = { box: DEFAULT_BOX, spelling: 'all', colorBy: 'speed', showNames: false };

export function isFretboardConfig(v: unknown): v is FretboardConfig {
  if (!v || typeof v !== 'object') return false;
  const c = v as FretboardConfig;
  return (
    isFretBox(c.box) &&
    isSavedSpelling(c.spelling) &&
    typeof c.colorBy === 'string' &&
    (COLOR_BY as readonly string[]).includes(c.colorBy) &&
    typeof c.showNames === 'boolean' &&
    (c.length === undefined || isRoundLength(c.length)) &&
    (c.frets === undefined || isFretCount(c.frets)) &&
    (c.splitSpellings === undefined || typeof c.splitSpellings === 'boolean')
  );
}

/** Settings that follow the user across devices. */
export interface SyncedSettings {
  drill: DrillConfig;
  /** Added later: older saved settings leave it out (the default applies). */
  fretboard: FretboardConfig;
  a4Hz: number;
  /** Pause the drill when no note is picked for `autoPauseSec` seconds. */
  autoPause: boolean;
  autoPauseSec: number;
  /** Added later: older saved settings leave it out (the default applies). */
  theme?: ThemeId;
}

/** Color themes (their colors live in web/src/lib/themes.ts). */
export const THEME_IDS = ['monkeytype', 'car_bumper', 'pickled_onion'] as const;
export type ThemeId = (typeof THEME_IDS)[number];
export const DEFAULT_THEME: ThemeId = 'monkeytype';
export const isThemeId = (v: unknown): v is ThemeId => (THEME_IDS as readonly unknown[]).includes(v);

export const AUTO_PAUSE_MIN_SEC = 2;
export const AUTO_PAUSE_MAX_SEC = 60;

export const DEFAULT_SYNCED: SyncedSettings = {
  drill: {
    roots: ['C', 'C#', 'Db', 'D', 'D#', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'G#', 'Ab', 'A', 'A#', 'Bb', 'B'],
    intervals: ['1'],
  },
  fretboard: DEFAULT_FRETBOARD,
  a4Hz: 440,
  autoPause: true,
  autoPauseSec: 10,
};

/** The auto-pause window in ms, or null when auto-pause is off. */
export function autoPauseMs(s: SyncedSettings): number | null {
  return s.autoPause ? s.autoPauseSec * 1000 : null;
}

export type AudioSourceKind = 'browser' | 'helper';

/** A stretch of practice under one drill configuration. */
export interface SegmentRecord {
  id: string;
  startedAt: number;
  drill: DrillConfig;
  source: AudioSourceKind;
  /** Added later: missing means chord tones. */
  mode?: DrillMode;
  /** Fretboard drill: the box being practised. */
  box?: FretBox;
}

/** One answered target. Append-only: never edited after creation. */
export interface AttemptRecord {
  id: string;
  segmentId: string;
  /** Wall-clock time (epoch ms) of the correct pick. */
  at: number;
  root: string;
  interval: string;
  targetPc: number;
  /** Correct pick minus the moment this target became current, ms. */
  responseMs: number;
  /** A pause (manual or automatic) happened during this attempt: left out of time averages. */
  interrupted: boolean;
  /** The auto-pause fired during this attempt (counted as a timeout). */
  autoPaused: boolean;
  /** MIDI numbers of wrong notes played while this target was current. */
  wrong: number[];
  source: AudioSourceKind;
  /** Added later: missing means chord tones. */
  mode?: DrillMode;
  /** MIDI note of the correct pick (added later). */
  midi?: number;
  /** Fretboard drill: the square played, as string (1 = highest) and fret. */
  string?: number;
  fret?: number;
  /** Fretboard drill: the box the note was played in (added later; older answers have it on their segment only). */
  box?: FretBox;
}

export interface SyncRequest {
  segments: SegmentRecord[];
  attempts: AttemptRecord[];
}

export type StatsRange = 'today' | '7d' | '30d' | 'all';

export interface StatsGroup {
  key: string;
  /** Answered targets. */
  n: number;
  /** Median response over attempts without a pause, ms (null when none). */
  medianMs: number | null;
  wrong: number;
  timeouts: number;
}

export interface StatsDay {
  /** Local date, YYYY-MM-DD. */
  day: string;
  n: number;
  medianMs: number | null;
  accuracy: number | null;
}

/** The fretboard's history: the newest tries of each square under each name it was asked as (GET /api/fretboard). */
export interface FretboardHistory {
  tries: FretTry[];
}

export interface StatsResponse {
  range: StatsRange;
  totals: { n: number; wrong: number; accuracy: number | null; medianMs: number | null; timeouts: number };
  byRoot: StatsGroup[];
  byInterval: StatsGroup[];
  daily: StatsDay[];
}
