// Records exchanged between the web app and the Worker.

import {
  STANDARD_TUNING,
  isBoxShape,
  isFretBox,
  isFretCount,
  isSavedSpelling,
  shapeBox,
  shapeOf,
  type BoxShape,
  type FretBox,
  type FretTry,
  type Spelling,
} from './fretboard';
import { INSTRUMENTS, type InstrumentId } from './instruments';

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
  /** How long a timed round lasts. Added later: missing means one minute (see roundLength).
   *  Saved as 'endless' (with no goal) before Endless became a goal of its own. */
  length?: RoundLength | 'endless';
  /** What ends a session: the clock, a number of right notes, or nothing. Added later: missing means time (see roundLimit). */
  goal?: RoundGoal;
  /** Right notes in a notes session. Added later: missing means the first of NOTE_COUNTS; an old count (25, 50, 100) means the one in its place (see roundLimit). */
  notes?: NoteCount;
  /** Frets drawn on the board. Added later: missing means the instrument's default (see fretCount). */
  frets?: number;
  /** Split black-key squares into a sharp half and a flat half, each with its own stats. Added later: missing means off. */
  splitSpellings?: boolean;
  /** Box shape: a preset size, or custom. Added later: missing means the preset the box's size matches, else custom (see boxShape). */
  shape?: BoxShape;
  /** The last custom box, brought back when Custom is picked again. Missing: the instrument's default box. */
  customBox?: FretBox;
  /** Which answers the squares show: those played in a box of this size, or all. Added later: missing means this size. */
  data?: StatsData;
}

/** Fretboard Data option: stats from boxes of the current size, or from every size. */
export const STATS_DATA = ['size', 'all'] as const;
export type StatsData = (typeof STATS_DATA)[number];

export function isStatsData(v: unknown): v is StatsData {
  return (STATS_DATA as readonly unknown[]).includes(v);
}

export function boxShape(c: FretboardConfig): BoxShape {
  return isBoxShape(c.shape) ? c.shape : shapeOf(c.box);
}

export function fretCount(c: FretboardConfig, instrument: InstrumentId = 'guitar'): number {
  return isFretCount(c.frets) ? c.frets : INSTRUMENTS[instrument].defaultFrets;
}

/** Timed round lengths in minutes. */
export const ROUND_LENGTHS = [1, 3, 5] as const;
export type RoundLength = (typeof ROUND_LENGTHS)[number];

export function isRoundLength(v: unknown): v is RoundLength {
  return (ROUND_LENGTHS as readonly unknown[]).includes(v);
}

export function roundLength(c: FretboardConfig): RoundLength {
  return isRoundLength(c.length) ? c.length : 1;
}

/** What ends a session: its time limit, a number of right notes, or only End session. */
export const ROUND_GOALS = ['time', 'notes', 'endless'] as const;
export type RoundGoal = (typeof ROUND_GOALS)[number];

export function isRoundGoal(v: unknown): v is RoundGoal {
  return (ROUND_GOALS as readonly unknown[]).includes(v);
}

/** Notes sessions: right notes to play. */
export const NOTE_COUNTS = [30, 60, 120] as const;
export type NoteCount = (typeof NOTE_COUNTS)[number];

export function isNoteCount(v: unknown): v is NoteCount {
  return (NOTE_COUNTS as readonly unknown[]).includes(v);
}

/** The counts offered before NOTE_COUNTS; a saved one reads as the new count in its place. */
const OLD_NOTE_COUNTS: readonly unknown[] = [25, 50, 100];

function savedNoteCount(v: unknown): NoteCount | undefined {
  if (isNoteCount(v)) return v;
  const i = OLD_NOTE_COUNTS.indexOf(v);
  return i < 0 ? undefined : NOTE_COUNTS[i];
}

/** How a session ends: after minutes, after right notes, or never. */
export type RoundLimit = { goal: 'time'; length: RoundLength } | { goal: 'notes'; length: NoteCount } | { goal: 'endless' };

export function roundLimit(c: FretboardConfig): RoundLimit {
  const goal = c.goal ?? (c.length === 'endless' ? 'endless' : 'time');
  if (goal === 'endless') return { goal };
  if (goal === 'notes') return { goal, length: savedNoteCount(c.notes) ?? NOTE_COUNTS[0] };
  return { goal, length: roundLength(c) };
}

/** First boot: 12 frets on the lowest string, open to fret 11. */
export function defaultFretboard(instrument: InstrumentId): FretboardConfig {
  const { tuning, defaultBox } = INSTRUMENTS[instrument];
  const lowest = { loString: tuning.length, hiString: tuning.length, loFret: 0, hiFret: 0 };
  const box = shapeBox(lowest, '12x1', tuning) ?? defaultBox;
  return { box, shape: '12x1', spelling: 'all', colorBy: 'speed', showNames: false };
}

export const DEFAULT_FRETBOARD: FretboardConfig = defaultFretboard('guitar');

/** `tuning`: the instrument the box is on (a box can be valid on one and not another). */
export function isFretboardConfig(v: unknown, tuning: readonly number[] = STANDARD_TUNING): v is FretboardConfig {
  if (!v || typeof v !== 'object') return false;
  const c = v as FretboardConfig;
  return (
    isFretBox(c.box, tuning) &&
    isSavedSpelling(c.spelling) &&
    typeof c.colorBy === 'string' &&
    (COLOR_BY as readonly string[]).includes(c.colorBy) &&
    typeof c.showNames === 'boolean' &&
    (c.length === undefined || c.length === 'endless' || isRoundLength(c.length)) &&
    (c.goal === undefined || isRoundGoal(c.goal)) &&
    (c.notes === undefined || savedNoteCount(c.notes) !== undefined) &&
    (c.frets === undefined || isFretCount(c.frets)) &&
    (c.splitSpellings === undefined || typeof c.splitSpellings === 'boolean') &&
    (c.shape === undefined || isBoxShape(c.shape)) &&
    (c.customBox === undefined || isFretBox(c.customBox, tuning)) &&
    (c.data === undefined || isStatsData(c.data))
  );
}

/** One instrument's drill choices. */
export interface InstrumentSettings {
  drill: DrillConfig;
  fretboard: FretboardConfig;
}

/** Settings that follow the user across devices. */
export interface SyncedSettings {
  /** Guitar's chord-tone choices (bass has its own, in `bass`). */
  drill: DrillConfig;
  /** Guitar's fretboard choices. Added later: older saved settings leave it out (the default applies). */
  fretboard: FretboardConfig;
  /** Bass's drill choices. Added later: missing means the defaults. */
  bass?: InstrumentSettings;
  /** The instruments the user plays (at least one). Added later: missing means both. */
  instruments?: InstrumentId[];
  /** The instrument in use. Added later: missing means the first one played. */
  instrument?: InstrumentId;
  a4Hz: number;
  /** Pause the drill when no note is picked for `autoPauseSec` seconds. */
  autoPause: boolean;
  autoPauseSec: number;
  /** Offer the Custom box shape on the Fretboard page and its stats. Added later: missing means off. */
  customBoxes?: boolean;
  /** Added later: older saved settings leave it out (the default applies). */
  theme?: ThemeChoice;
  /** The user's own colors, used when `theme` is 'custom'. */
  customTheme?: ThemeColors;
  /** Added later: older saved settings leave it out (the theme's heatmap applies). */
  heatmap?: HeatmapChoice;
  /** The user's own heatmap colors, used when `heatmap` is 'custom'. */
  customHeat?: string[];
}

/** Color themes (their colors live in web/src/lib/themes.ts). */
export const THEME_IDS = [
  'turtle',
  'monkeytype',
  'car_bumper',
  'pickled_onion',
  'sob_rock',
  'after_laughter',
  'lost_weekend',
  'wolfgang',
  'somethin_else',
] as const;
export type ThemeId = (typeof THEME_IDS)[number];
export const DEFAULT_THEME: ThemeId = 'turtle';
export const isThemeId = (v: unknown): v is ThemeId => (THEME_IDS as readonly unknown[]).includes(v);
/** A preset, or the user's own colors (`customTheme`). */
export type ThemeChoice = ThemeId | 'custom';
export const isThemeChoice = (v: unknown): v is ThemeChoice => v === 'custom' || isThemeId(v);

/** The colors every theme sets, in Monkeytype's order (less its extra error color, plus `good`). */
export const THEME_COLOR_KEYS = ['bg', 'main', 'caret', 'sub', 'subAlt', 'text', 'error', 'good'] as const;
export type ThemeColorKey = (typeof THEME_COLOR_KEYS)[number];
export type ThemeColors = Record<ThemeColorKey, string>;
export const isHexColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/.test(v);
export function isThemeColors(v: unknown): v is ThemeColors {
  if (!v || typeof v !== 'object') return false;
  const c = v as Record<string, unknown>;
  // Themes saved before the extra error color was dropped still carry it.
  const keys = Object.keys(c).filter((k) => k !== 'errorExtra');
  return keys.length === THEME_COLOR_KEYS.length && THEME_COLOR_KEYS.every((k) => isHexColor(c[k]));
}

/** Matplotlib's perceptually uniform sequential colormaps. */
export const HEAT_MAPS = ['viridis', 'plasma', 'inferno', 'magma', 'cividis'] as const;
export type HeatMap = (typeof HEAT_MAPS)[number];
export const isHeatMap = (v: unknown): v is HeatMap => (HEAT_MAPS as readonly unknown[]).includes(v);

/** The fretboard heatmap: the theme's own, the user's colors (`customHeat`), or a colormap. */
export type HeatmapChoice = 'theme' | 'custom' | HeatMap;
export const isHeatmapChoice = (v: unknown): v is HeatmapChoice => v === 'theme' || v === 'custom' || isHeatMap(v);
/** Two or three colors, worst to best. */
export const isHeatColors = (v: unknown): v is string[] =>
  Array.isArray(v) && (v.length === 2 || v.length === 3) && v.every(isHexColor);

export const AUTO_PAUSE_MIN_SEC = 2;
export const AUTO_PAUSE_MAX_SEC = 60;

export const DEFAULT_DRILL: DrillConfig = {
  roots: ['C', 'C#', 'Db', 'D', 'D#', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'G#', 'Ab', 'A', 'A#', 'Bb', 'B'],
  intervals: ['1'],
};

export const DEFAULT_SYNCED: SyncedSettings = {
  drill: DEFAULT_DRILL,
  fretboard: DEFAULT_FRETBOARD,
  a4Hz: 440,
  autoPause: true,
  autoPauseSec: 30,
};

/** An instrument's drill choices (guitar's sit at the top level, where they were before bass). */
export function instrumentSettings(s: SyncedSettings, id: InstrumentId): InstrumentSettings {
  if (id === 'guitar') return { drill: s.drill, fretboard: s.fretboard };
  return s.bass ?? { drill: DEFAULT_DRILL, fretboard: defaultFretboard('bass') };
}

/** The settings change that stores an instrument's drill choices. */
export function instrumentPatch(s: SyncedSettings, id: InstrumentId, patch: Partial<InstrumentSettings>): Partial<SyncedSettings> {
  if (id === 'guitar') return patch;
  return { bass: { ...instrumentSettings(s, id), ...patch } };
}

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
  /** Added later: missing means guitar. */
  instrument?: InstrumentId;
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
  /** Added later: missing means guitar. */
  instrument?: InstrumentId;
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

/** How the Stats page's fretboard chart groups tries: a point per day, or per session. */
export type TallyBy = 'day' | 'session';

/**
 * One fretboard square's tries in one box, on one local day or in one session:
 * sums, so the page can work out speed and accuracy.
 */
export interface FretTally {
  string: number;
  fret: number;
  /** Local date (YYYY-MM-DD) of the day, or of the session's first try. */
  day: string;
  /** The session's id (its segment); null when grouped by day. */
  session: string | null;
  /** The first try's time (epoch ms). */
  at: number;
  /** The box the tries were played in, and its size (see boxSize); null for answers saved without a box. */
  box: FretBox | null;
  size: string | null;
  n: number;
  /** Tries with no pause in them, and their total time: the speed. */
  timed: number;
  sumMs: number;
  /** Tries with a wrong note before the right one. */
  missed: number;
}

export interface FretTalliesResponse {
  tallies: FretTally[];
}

export interface StatsResponse {
  range: StatsRange;
  totals: { n: number; wrong: number; accuracy: number | null; medianMs: number | null; timeouts: number };
  byRoot: StatsGroup[];
  byInterval: StatsGroup[];
  daily: StatsDay[];
}
