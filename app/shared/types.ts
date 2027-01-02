// Records exchanged between the web app and the Worker.

import {
  STANDARD_TUNING,
  isBoxShape,
  isFretBox,
  isFretCount,
  isSavedSpelling,
  shapeBox,
  shapeOf,
  type CellStats,
  type BoxShape,
  type FretBox,
  type Spelling,
} from './fretboard';
import { INSTRUMENTS, type InstrumentId } from './instruments';
import { INTERVAL_PRESETS, ROOT_FRETS, isDrillInterval, isRootFret, type RootChoice } from './intervals';
import { isChordPack, type ChordPack } from './chordShapes';
import { ROOTS, isRoot } from './theory';

/**
 * Which drill a record comes from.
 * Intervals answered in Learn, with the answer showing, are 'intervals-learn': kept, but in no stats.
 * So are answers on the Chart page ('charts'), where the next chord is seen coming.
 * 'chord-shapes' is the Chords drill; 'chords' in the database is the Chord Tones drill there once was.
 */
export const DRILL_MODES = ['fretboard', 'intervals', 'intervals-learn', 'charts', 'chord-shapes'] as const;
export type DrillMode = (typeof DRILL_MODES)[number];

export function isDrillMode(v: unknown): v is DrillMode {
  return typeof v === 'string' && (DRILL_MODES as readonly string[]).includes(v);
}

/** The intervals drill, learning or not: its records are made alike. */
export function isIntervalsMode(v: DrillMode | undefined): boolean {
  return v === 'intervals' || v === 'intervals-learn';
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

export function roundLength(c: RoundChoice): RoundLength {
  return isRoundLength(c.length) ? c.length : 1;
}

/** What ends a session: its time limit, a number of right notes, or only End session. */
export const ROUND_GOALS = ['time', 'notes', 'endless'] as const;
/** The intervals drill's also has Learn: endless, with the answers showing. */
export const INTERVAL_GOALS = ['learn', ...ROUND_GOALS] as const;
/** The chart drill's go by times through the chart, not notes. */
export const CHART_GOALS = ['loops', 'time', 'endless'] as const;
/** The chords drill's. */
export const CHORD_GOALS = ['time', 'endless'] as const;
export type RoundGoal = (typeof INTERVAL_GOALS)[number] | (typeof CHART_GOALS)[number] | (typeof CHORD_GOALS)[number];

/** Notes sessions: right notes to play. */
export const NOTE_COUNTS = [30, 60, 120] as const;
export type NoteCount = (typeof NOTE_COUNTS)[number];

export function isNoteCount(v: unknown): v is NoteCount {
  return (NOTE_COUNTS as readonly unknown[]).includes(v);
}

/** Loops sessions: times through the chart, or the bars picked in it. */
export const LOOP_COUNTS = [1, 2, 3, 5] as const;
export type LoopCount = (typeof LOOP_COUNTS)[number];

/** The counts offered before NOTE_COUNTS; a saved one reads as the new count in its place. */
const OLD_NOTE_COUNTS: readonly unknown[] = [25, 50, 100];

function savedNoteCount(v: unknown): NoteCount | undefined {
  if (isNoteCount(v)) return v;
  const i = OLD_NOTE_COUNTS.indexOf(v);
  return i < 0 ? undefined : NOTE_COUNTS[i];
}

/** A session with nothing to end it but End session. */
export const isOpenEnded = (limit: RoundLimit) => limit.goal === 'endless' || limit.goal === 'learn';

/** How a session ends: after minutes, after right notes, after times through a chart, or never. */
export type RoundLimit =
  | { goal: 'time'; length: RoundLength }
  | { goal: 'notes'; length: NoteCount }
  | { goal: 'loops'; length: LoopCount }
  | { goal: 'endless' } | { goal: 'learn' };

/** The saved choices a session's limit is read from. */
export type RoundChoice = Pick<FretboardConfig, 'length' | 'goal' | 'notes'> & {
  /** Chart drill only. */
  loops?: LoopCount;
};

export function roundLimit(c: RoundChoice): RoundLimit {
  const goal = c.goal ?? (c.length === 'endless' ? 'endless' : 'time');
  if (goal === 'endless' || goal === 'learn') return { goal };
  if (goal === 'loops') return { goal, length: c.loops ?? LOOP_COUNTS[0] };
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
    (c.goal === undefined || (ROUND_GOALS as readonly unknown[]).includes(c.goal)) &&
    (c.notes === undefined || savedNoteCount(c.notes) !== undefined) &&
    (c.frets === undefined || isFretCount(c.frets)) &&
    (c.splitSpellings === undefined || typeof c.splitSpellings === 'boolean') &&
    (c.shape === undefined || isBoxShape(c.shape)) &&
    (c.customBox === undefined || isFretBox(c.customBox, tuning))
  );
}

/** What the circle on the intervals diagram says, and so where it can be: its fret, or its note. */
export const INTERVAL_BY = ['fret', 'note'] as const;
export type IntervalBy = (typeof INTERVAL_BY)[number];

export const FRET_PICKS = ['random', 'fixed'] as const;
export type FretPick = (typeof FRET_PICKS)[number];

export const NOTE_PICKS = ['one', 'multiple'] as const;
export type NotePick = (typeof NOTE_PICKS)[number];

/** Where a drill's roots can be. */
export interface RootPicks {
  by: IntervalBy;
  /** By fret: always `fret`, or any in `fretRange`. */
  fretPick: FretPick;
  fret: number;
  /** Lowest and highest random fret. Added later: missing means all of ROOT_FRETS. */
  fretRange?: [number, number];
  /** By note: always `root`, or any of `roots`. Added later: missing means multiple. */
  notePick?: NotePick;
  /** Missing until one is picked: the first of `roots`. */
  root?: string;
  roots: string[];
}

/** Intervals drill choices. */
export interface IntervalsConfig extends RoundChoice, RootPicks {
  /** The intervals asked, in DRILL_INTERVALS order. */
  intervals: string[];
}

/** Chords drill choices. */
export interface ChordsConfig extends RoundChoice, RootPicks {
  /** Ids of the shapes never to ask. */
  skip?: string[];
  /** What was learned before the chord tree, still in older saved settings. */
  pack?: ChordPack;
}

/** More shapes than the app will have, and longer than their ids get. */
const MAX_SKIP = 600;
const MAX_SHAPE_ID = 40;

export const DEFAULT_INTERVALS: IntervalsConfig = {
  by: 'fret',
  fretPick: 'fixed',
  fret: 5,
  roots: [...ROOTS],
  intervals: [...INTERVAL_PRESETS.foundational],
};

export const DEFAULT_CHORDS: ChordsConfig = {
  goal: 'time',
  length: 3,
  by: 'fret',
  fretPick: 'random',
  fret: 5,
  roots: [...ROOTS],
};

/** What ended a chords session before there was a mix. Still in older saved settings. */
const OLD_CHORD_GOAL: unknown = 'review';

/** Saved chords choices as they are now: one that ended with the review gets the default session. */
export function currentChords(c: ChordsConfig): ChordsConfig {
  return c.goal === OLD_CHORD_GOAL ? { ...c, goal: DEFAULT_CHORDS.goal, length: DEFAULT_CHORDS.length } : c;
}

/** The lowest and highest fret a random root can be on. */
export function fretRange(c: RootPicks): [number, number] {
  return c.fretRange ?? [ROOT_FRETS[0], ROOT_FRETS[ROOT_FRETS.length - 1]];
}

/** By fret: the frets the root can be on. */
export function askedFrets(c: RootPicks): number[] {
  if (c.fretPick === 'fixed') return [c.fret];
  const [low, high] = fretRange(c);
  return ROOT_FRETS.filter((f) => f >= low && f <= high);
}

/** By note: the notes the root can be. */
export function askedRoots(c: RootPicks): string[] {
  return c.notePick === 'one' ? [c.root ?? c.roots[0]] : c.roots;
}

function isFretRange(v: unknown): v is [number, number] {
  return Array.isArray(v) && v.length === 2 && v.every(isRootFret) && v[0] <= v[1];
}

export const rootChoice = (c: RootPicks): RootChoice =>
  c.by === 'note' ? { by: 'note', roots: askedRoots(c) } : { by: 'fret', frets: askedFrets(c) };

function isRootPicks(c: RootPicks): boolean {
  return (
    (INTERVAL_BY as readonly unknown[]).includes(c.by) &&
    (FRET_PICKS as readonly unknown[]).includes(c.fretPick) &&
    isRootFret(c.fret) &&
    (c.fretRange === undefined || isFretRange(c.fretRange)) &&
    (c.notePick === undefined || (NOTE_PICKS as readonly unknown[]).includes(c.notePick)) &&
    (c.root === undefined || isRoot(c.root)) &&
    Array.isArray(c.roots) &&
    c.roots.length >= 1 &&
    c.roots.every(isRoot)
  );
}

export function isIntervalsConfig(v: unknown): v is IntervalsConfig {
  if (!v || typeof v !== 'object') return false;
  const c = v as IntervalsConfig;
  return (
    isRootPicks(c) &&
    Array.isArray(c.intervals) &&
    c.intervals.length >= 1 &&
    c.intervals.every(isDrillInterval) &&
    (c.length === undefined || isRoundLength(c.length)) &&
    (c.goal === undefined || (INTERVAL_GOALS as readonly unknown[]).includes(c.goal)) &&
    (c.notes === undefined || isNoteCount(c.notes))
  );
}

export function isChordsConfig(v: unknown): v is ChordsConfig {
  if (!v || typeof v !== 'object') return false;
  const c = v as ChordsConfig;
  return (
    isRootPicks(c) &&
    (c.pack === undefined || isChordPack(c.pack)) &&
    // A shape the app no longer has is no reason to refuse the rest.
    (c.skip === undefined || (Array.isArray(c.skip) && c.skip.length <= MAX_SKIP && c.skip.every((id) => typeof id === 'string' && id.length <= MAX_SHAPE_ID))) &&
    (c.length === undefined || isRoundLength(c.length)) &&
    (c.goal === undefined || c.goal === OLD_CHORD_GOAL || (CHORD_GOALS as readonly unknown[]).includes(c.goal))
  );
}

/** One instrument's drill choices. */
export interface InstrumentSettings {
  fretboard: FretboardConfig;
  /** Added later: missing means DEFAULT_INTERVALS. */
  intervals?: IntervalsConfig;
}

/** Settings that follow the user across devices. */
export interface SyncedSettings {
  /** Guitar's fretboard choices (bass has its own, in `bass`). Added later: older saved settings leave it out (the default applies). */
  fretboard: FretboardConfig;
  /** Guitar's interval choices. Added later: missing means DEFAULT_INTERVALS. */
  intervals?: IntervalsConfig;
  /** The chords drill's choices: guitar only. Added later: missing means DEFAULT_CHORDS. */
  chords?: ChordsConfig;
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

export const DEFAULT_SYNCED: SyncedSettings = {
  fretboard: DEFAULT_FRETBOARD,
  a4Hz: 440,
  autoPause: true,
  autoPauseSec: 30,
};

/** An instrument's drill choices (guitar's sit at the top level, where they were before bass). */
export function instrumentSettings(s: SyncedSettings, id: InstrumentId): InstrumentSettings {
  if (id === 'guitar') return { fretboard: s.fretboard, intervals: s.intervals };
  return s.bass ?? { fretboard: defaultFretboard('bass') };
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
  mode: DrillMode;
  /** Fretboard drill: the box being practised. */
  box?: FretBox;
  /** Intervals and chords drills: what the root was shown as. */
  by?: IntervalBy;
  /** Chords drill, before the chord tree. */
  pack?: ChordPack;
  /** Added later: missing means guitar. */
  instrument?: InstrumentId;
}

/** One answered target. Append-only: never edited after creation. */
export interface AttemptRecord {
  id: string;
  segmentId: string;
  /** Wall-clock time (epoch ms) of the correct pick (a chord's last one). */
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
  mode: DrillMode;
  /** MIDI note of the correct pick (added later). */
  midi?: number;
  /** Fretboard and intervals drills: the square played, as string (1 = highest) and fret. Chords drill, and a chart's chords: the root's, played or not. */
  string?: number;
  fret?: number;
  /** Intervals drill: the root's square. */
  rootString?: number;
  rootFret?: number;
  /** Chords drill, and a chart's chords: which shape (see ChordShape), whether it had to be shown, and each note as it was played: its string, and ms since the chord came up (since the last pause, if there was one). */
  shape?: string;
  shown?: boolean;
  picks?: [string: number, ms: number][];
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

/** How the Stats page's fretboard chart groups tries: a point per day, or per session. */
export type TallyBy = 'day' | 'session';

/**
 * One fretboard square's tries in one box, on one local day or in one session,
 * and how it stood in that box by the end of it.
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
  /**
   * Its average time (pauses left out; null: none timed) and share of missed
   * tries over its newest STATS_WINDOW tries in this box by then, tries from
   * before the range included.
   */
  avgMs: number | null;
  errorRate: number;
}

export interface FretTallies {
  tallies: FretTally[];
  /** How each square stood in each box when the range began: one tally for all its tries before it (`session` null). */
  before: FretTally[];
}

/**
 * One fretboard square as it stood at the end of a day or session it was played
 * in: its stats over its newest tries by then in boxes of one size, all since
 * the range began.
 */
export interface FretStep extends CellStats {
  string: number;
  fret: number;
  /** The name it was asked as (A# and Bb apart); null: all its names together. */
  name: string | null;
  /** Local date (YYYY-MM-DD) of its last try that day or session. */
  day: string;
  /** The session's id (its segment); null when grouped by day. */
  session: string | null;
  /** That last try's time (epoch ms). */
  at: number;
}

/**
 * One interval shape as it stood at the end of a day or session it was played
 * in: its stats over its newest tries by then, all since the range began.
 */
export interface ShapeStep extends CellStats {
  /** Its stats over its newest tries by then, those from before the range too. */
  running: CellStats;
  /** The shape (see Shape in intervals.ts). */
  strings: number;
  frets: number;
  /** The interval it was asked as; null: whichever it was. */
  name: string | null;
  /** Local date (YYYY-MM-DD) of its last try that day or session. */
  day: string;
  /** The session's id (its segment); null when grouped by day. */
  session: string | null;
  /** That last try's time (epoch ms). */
  at: number;
  /** All its tries in the range by then, not just those its stats count. */
  total: number;
}
