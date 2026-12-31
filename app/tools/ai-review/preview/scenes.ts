// The states of the app the preview can show. A text is previewed in the first
// scene here that has it (the review page looks through all of them), so when
// new text only shows in some new state, add a scene for it.

import type { SyncedSettings } from '../../../shared/types';
import { DEFAULT_CHORDS, DEFAULT_FRETBOARD, DEFAULT_INTERVALS, type ChordsConfig, type IntervalsConfig } from '../../../shared/types';
import type { FretBox } from '../../../shared/fretboard';
import type { Item } from '../types';
import { CHART } from './data';

export interface Scene {
  id: string;
  /** Page, and the state it is in. */
  label: string;
  /** The page's address. */
  page: string;
  /** Signed in (otherwise a guest). */
  user?: boolean;
  synced?: Partial<SyncedSettings>;
  /** Practice history: a week (the default), a single try, or none. */
  history?: 'week' | 'one' | 'none';
  /** The guitar's saved input: the helper (the default), a browser input, or none. */
  input?: 'helper' | 'browser' | null;
  /** The helper app: running (the default), not running, not answering yet, or sending no sound. */
  helper?: 'on' | 'off' | 'hang' | 'silent';
  fakeHelper?: boolean;
  /** False: nothing played yet. */
  notes?: boolean;
  /** How far off the tuner's note is, in cents. */
  tuner?: number;
  clipping?: boolean;
  /** Some detection settings differ from the defaults. */
  changed?: boolean;
  colorModel?: 'hsl' | 'rgb';
  /** More of what this computer has saved, by its key. */
  saved?: Record<string, unknown>;
  detector?: 'hang';
  micNames?: boolean;
  clipboard?: boolean;
  api?: Record<string, { status?: number; body: unknown } | 'hang'>;
  /** Timers (by length in ms) that never fire. */
  hold?: number[];
  /** Gets the page into the state, once it has loaded. `error` is the made-up text of an error scene. */
  act?: (error: string) => Promise<void>;
}

// ---- Hands on the page ------------------------------------------------------

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function find(selector: string, n = 0): Promise<HTMLElement> {
  for (let i = 0; i < 150; i++) {
    const el = document.querySelectorAll<HTMLElement>(selector)[n];
    if (el) return el;
    await wait(20);
  }
  throw new Error(`nothing matches ${selector} (${n})`);
}
const click = async (selector: string, n = 0) => (await find(selector, n)).click();
async function fill(selector: string, value: string, n = 0) {
  const el = (await find(selector, n)) as HTMLInputElement;
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
async function hover(el: Element, on: Element = el) {
  const r = el.getBoundingClientRect();
  const at = { bubbles: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 };
  on.dispatchEvent(new PointerEvent('pointermove', at));
  await wait(50);
  return at;
}

const engine = () => import('../../../web/src/lib/audio/engine.svelte');
const fretboard = () => import('../../../web/src/lib/fretboard.svelte');
const intervals = () => import('../../../web/src/lib/intervals.svelte');
async function listen() {
  const { audio, startAudio } = await engine();
  await startAudio();
  for (let i = 0; i < 100 && audio.status !== 'running'; i++) await wait(20);
}

const openTuner = () => engine().then((e) => e.setTunerMode(true));
const calibration = () => import('../../../web/src/lib/calibration.svelte');
type Cal = Awaited<ReturnType<typeof calibration>>['cal'];
/** Calibration's popup, as far along as `state` says. */
const calibrate = (state: Partial<Cal> = {}) => async () => {
  await click('.setting .wide button');
  await find('dialog[open]');
  Object.assign((await calibration()).cal, state);
};
const CALIBRATED = {
  before: { picks: 12, heard: 9, octave: 2, extra: 6, double: 1 },
  after: { picks: 12, heard: 12, octave: 0, extra: 1, double: 0 },
  clipped: true,
  tooQuiet: true,
  changes: { gateDb: -48, onsetDb: 5, subharmonicCheck: 1 },
  from: { gateDb: -60, onsetDb: 7, subharmonicCheck: 0 },
} as Cal['result'] & object;

async function tune() {
  await openTuner();
  await listen();
}

const board = (patch: Partial<SyncedSettings['fretboard']>) => ({ fretboard: { ...DEFAULT_FRETBOARD, ...patch } });
/** A session in the All box, its first note Bb on the D string. */
async function allSession() {
  await listen();
  const { fret, board: b, startOrResume } = await fretboard();
  startOrResume();
  for (let i = 0; i < 50 && fret.phase !== 'running'; i++) await wait(20);
  b.engine.queue[0] = { ...b.engine.queue[0], root: 'Bb', square: { string: 4, fret: 8, midi: 58 } };
  b.refresh();
  return b;
}
/** A finished round. */
async function fretboardDone(box = DEFAULT_FRETBOARD.box) {
  await listen();
  const { fret } = await fretboard();
  const { averages, round } = await import('./data');
  fret.summary = {
    ...round(box),
    limit: { goal: 'notes', length: 30 },
    early: false,
    activeMs: 60_000,
    box,
    spelling: 'all',
    instrument: 'guitar',
    averages: averages(box),
  };
  fret.phase = 'done';
}
const ALL = board({ shape: 'all', box: { loString: 1, hiString: 6, loFret: 0, hiFret: 11 } });
const VIEW = '.stats .pickers .seg';

const picks = (patch: Partial<IntervalsConfig>) => ({ intervals: { ...DEFAULT_INTERVALS, ...patch } });
async function intervalsSession() {
  await listen();
  const { drill, session, startOrResume } = await intervals();
  startOrResume();
  for (let i = 0; i < 50 && drill.phase !== 'running'; i++) await wait(20);
  session.refresh();
}
/** A finished round, its note history open. */
async function intervalsDone() {
  await listen();
  const { drill } = await intervals();
  const { intervalRound } = await import('./data');
  const { intervalSettings } = await import('../../../web/src/lib/settings.svelte');
  drill.summary = { ...intervalRound(), limit: { goal: 'time', length: 1 }, early: false, activeMs: 60_000, config: intervalSettings() };
  drill.phase = 'done';
  await click('.results .icon');
}

const chordPicks = (patch: Partial<ChordsConfig>) => ({ chords: { ...DEFAULT_CHORDS, ...patch } });
const chords = () => import('../../../web/src/lib/chords.svelte');
async function chordsReady() {
  await listen();
  const c = await chords();
  for (let i = 0; i < 100 && !c.chords.loaded; i++) await wait(20);
  return c;
}
async function chordsSession() {
  const c = await chordsReady();
  c.startOrResume();
  await find('.chord.current');
  return c;
}
/** A note played for the current chord: one of its own, or one in no chord there. */
async function playForChord(c: Awaited<ReturnType<typeof chordsReady>>, n: number | null) {
  const { notes } = c.session.engine.queue[0].voicing!;
  const now = performance.now();
  // As a detected note gets there: the session's own handler does the counting.
  (c.session as unknown as { onEvent(e: object): void }).onEvent({
    kind: 'note', midi: n === null ? Math.max(...notes.map((x) => x.midi)) + 1 : notes[n].midi, pluckMs: now, receivedMs: now,
  });
}
/** A finished session. */
async function chordsDone() {
  const c = await chordsReady();
  const { intervalRound } = await import('./data');
  const { chordSettings } = await import('../../../web/src/lib/settings.svelte');
  const config = chordSettings();
  const names = ['Cmaj7', 'F7', 'Dm7', 'Bm7b5'];
  const chord = (name: string, i: number, ms: number) => ({ name, done: true, interrupted: false, ms, misses: i === 1 ? [{ midi: 47, outside: false }] : [] });
  c.chords.summary = {
    ...intervalRound(),
    outside: 0,
    history: names.map((n, i) => chord(n, i, 5200 + 700 * i)),
    kinds: ['maj7', '7', 'm7', 'm7b5'].map((n, i) => chord(n, i, 1300 + 170 * i)),
    limit: { goal: 'review' },
    early: false,
    activeMs: 60_000,
    config,
  };
  c.chords.phase = 'done';
  await click('.results .icon');
}

const withChart = (config: object = {}) => ({ 'nt.charts': [CHART], 'nt.chartDrill': config });
const TRASH = '.panel .icons [aria-expanded]';
const withPlaylist = () => ({ ...withChart({ playlist: 'Turtle Set' }), 'nt.charts': [{ ...CHART, playlists: ['Turtle Set'] }] });
const charts = () => import('../../../web/src/lib/charts.svelte');
/** A session on a chart's chords, and how to play notes in it. */
async function chartChords() {
  await listen();
  const c = await charts();
  c.startOrResume();
  await find('.chord.current');
  return (midi: number) => {
    const now = performance.now();
    (c.session as unknown as { onEvent(e: object): void }).onEvent({ kind: 'note', midi, pluckMs: now, receivedMs: now });
  };
}

async function pinSquare() {
  const dot = await find('.stats svg .mean-dot');
  const svg = dot.closest('svg')!;
  svg.dispatchEvent(new MouseEvent('click', await hover(dot, svg)));
  await wait(50);
  await find('.stats svg .square-dot');
  svg.dispatchEvent(new PointerEvent('pointerleave'));
  await pointAtBoard();
}
async function pointAtBoard() {
  const square = await find('.stats svg .cell rect');
  await hover(square, square.closest('svg')!);
}

/** The Stats page's Intervals view, a shape under the pointer or (`keep`) selected. */
async function pointAtShape(keep = false) {
  await click(`${VIEW} button`, 1);
  const square = await find('.stats [data-shape].played');
  if (keep) square.click();
  await hover(square);
}

async function register(verify: string) {
  await fill('form input', 'turtle');
  await fill('form input', 'password1', 1);
  await fill('form input', verify, 2);
  ((await find('form')) as HTMLFormElement).requestSubmit();
}
async function changePassword() {
  await click('.setting button:not([aria-pressed]):not(.danger-fill)');
  for (const n of [0, 1, 2]) await fill('dialog input[type=password]', 'password1', n);
  ((await find('dialog form')) as HTMLFormElement).requestSubmit();
}

export const SCENES: Scene[] = [
  { id: 'fretboard', label: 'Fretboard', page: 'fretboard', synced: board({ goal: 'notes' }), act: listen },
  {
    id: 'fretboard-session',
    label: 'Fretboard, session',
    page: 'fretboard',
    act: async () => {
      await listen();
      const { fret, board: b, startOrResume } = await fretboard();
      startOrResume();
      for (let i = 0; i < 50 && fret.phase !== 'running'; i++) await wait(20);
      b.refresh();
    },
  },
  { id: 'fretboard-all', label: 'Fretboard, All, session', page: 'fretboard', synced: ALL, act: async () => void (await allSession()) },
  {
    id: 'fretboard-all-missed',
    label: 'Fretboard, All, missed',
    page: 'fretboard',
    synced: ALL,
    act: async () => {
      const b = await allSession();
      const now = performance.now() + 100;
      b.engine.onNote(57, now, now);
      b.refresh();
    },
  },
  {
    id: 'fretboard-paused',
    label: 'Fretboard, paused',
    page: 'fretboard',
    act: async () => {
      await listen();
      const { fret, board: b, startOrResume } = await fretboard();
      startOrResume();
      for (let i = 0; i < 50 && fret.phase !== 'running'; i++) await wait(20);
      b.suspend();
    },
  },
  {
    id: 'fretboard-results',
    label: 'Fretboard, results',
    page: 'fretboard',
    act: () => fretboardDone(),
  },
  {
    id: 'fretboard-results-split',
    label: 'Fretboard, results with notes twice in the box',
    page: 'fretboard',
    act: () => fretboardDone({ loString: 1, hiString: 6, loFret: 5, hiFret: 8 }),
  },
  {
    id: 'fretboard-results-all',
    label: 'Fretboard, results in the All box',
    page: 'fretboard',
    synced: ALL,
    act: () => fretboardDone(ALL.fretboard.box),
  },
  { id: 'intervals', label: 'Intervals', page: 'intervals', act: listen },
  { id: 'intervals-note', label: 'Intervals, by note', page: 'intervals', synced: picks({ by: 'note' }), act: listen },
  { id: 'intervals-one-note', label: 'Intervals, one note', page: 'intervals', synced: picks({ by: 'note', notePick: 'one', root: 'C' }), act: listen },
  { id: 'intervals-random', label: 'Intervals, random frets', page: 'intervals', synced: picks({ fretPick: 'random', fretRange: [3, 7] }), act: listen },
  { id: 'intervals-session', label: 'Intervals, session', page: 'intervals', act: intervalsSession },
  { id: 'intervals-learn', label: 'Intervals, Learn', page: 'intervals', synced: picks({ goal: 'learn' }), act: intervalsSession },
  {
    id: 'intervals-root-played',
    label: 'Intervals, root played',
    page: 'intervals',
    act: async () => {
      await intervalsSession();
      const { session } = await intervals();
      session.engine.leadPlayed = true;
      session.refresh();
    },
  },
  {
    id: 'intervals-missed',
    label: 'Intervals, missed across G-B',
    page: 'intervals',
    act: async () => {
      await intervalsSession();
      const { session } = await intervals();
      const e = session.engine;
      e.queue[0] = { ...e.queue[0], root: 'C', tones: ['3'], at: { from: { string: 3, fret: 5, midi: 60 }, answer: { string: 2, fret: 5, midi: 64 } } };
      const now = performance.now();
      e.onNote(60, now, now);
      e.onNote(62, now, now);
      session.refresh();
    },
  },
  {
    id: 'intervals-wrong-octave',
    label: 'Intervals, wrong octave',
    page: 'intervals',
    act: async () => {
      await intervalsSession();
      const { session } = await intervals();
      session.engine.leadPlayed = true;
      session.refresh();
      session.view.feedback = { text: 'F#', octave: 'F#3', correct: false, note: session.wrongNote(0, { ...session.engine.current, pc: 0 }), seq: 1 };
    },
  },
  { id: 'intervals-results', label: 'Intervals, results', page: 'intervals', act: intervalsDone },
  { id: 'intervals-results-random', label: 'Intervals, results on random frets', page: 'intervals', synced: picks({ fretPick: 'random' }), act: intervalsDone },
  { id: 'intervals-results-range', label: 'Intervals, results on a range of frets', page: 'intervals', synced: picks({ fretPick: 'random', fretRange: [3, 7] }), act: intervalsDone },
  { id: 'intervals-results-one-note', label: 'Intervals, results on one note', page: 'intervals', synced: picks({ by: 'note', notePick: 'one', root: 'C' }), act: intervalsDone },
  { id: 'intervals-results-note', label: 'Intervals, results by note', page: 'intervals', synced: picks({ by: 'note' }), act: intervalsDone },
  { id: 'chords', label: 'Chords', page: 'chords', act: async () => void (await chordsReady()) },
  { id: 'chords-note', label: 'Chords, by note', page: 'chords', synced: chordPicks({ by: 'note', pack: 'extension' }), act: async () => void (await chordsReady()) },
  { id: 'chords-session', label: 'Chords, session', page: 'chords', history: 'none', notes: false, act: async () => void (await chordsSession()) },
  { id: 'chords-session-note', label: 'Chords, session by note', page: 'chords', synced: chordPicks({ by: 'note' }), notes: false, act: async () => void (await chordsSession()) },
  {
    id: 'chords-repeat',
    label: 'Chords, a note played twice',
    page: 'chords',
    notes: false,
    act: async () => {
      const c = await chordsSession();
      await playForChord(c, 1);
      await playForChord(c, 1);
    },
  },
  {
    id: 'chords-shown',
    label: 'Chords, shown after two mistakes',
    page: 'chords',
    notes: false,
    act: async () => {
      const c = await chordsSession();
      await playForChord(c, 0);
      await playForChord(c, null);
      await playForChord(c, null);
    },
  },
  {
    id: 'chords-none-due',
    label: 'Chords, none due',
    page: 'chords',
    notes: false,
    act: async () => {
      const c = await chordsSession();
      for (let i = 0; i < 200 && c.chords.phase === 'running'; i++) {
        const n = c.session.engine.queue[0].voicing!.notes.length;
        for (let k = 0; k < n; k++) await playForChord(c, k);
      }
      c.chords.summary = null;
      c.chords.phase = 'idle';
    },
  },
  { id: 'chords-results', label: 'Chords, results', page: 'chords', act: chordsDone },
  { id: 'chart', label: 'Chart', page: 'chart', saved: withChart(), act: listen },
  {
    id: 'chart-delete',
    label: 'Chart, deleting',
    page: 'chart',
    saved: withChart(),
    act: async () => {
      await listen();
      await click(TRASH);
      await click('.panel .icons .menu button');
    },
  },
  {
    id: 'chart-key',
    label: 'Chart, changing key',
    page: 'chart',
    saved: { 'nt.charts': [{ ...CHART, playedIn: 'E-' }] },
    act: async () => {
      await listen();
      await click('.panel [aria-expanded].small');
      await find('.keys button');
    },
  },
  {
    id: 'chart-add',
    label: 'Chart, adding one',
    page: 'chart',
    saved: withChart(),
    act: async () => {
      await listen();
      await click('.panel .top > span > .icon-button');
    },
  },
  {
    id: 'chart-trash',
    label: 'Chart, trash can',
    page: 'chart',
    saved: withPlaylist(),
    act: async () => {
      await listen();
      await click(TRASH);
    },
  },
  { id: 'chart-playlist', label: 'Chart, a playlist', page: 'chart', saved: withPlaylist(), act: listen },
  {
    id: 'chart-playlist-delete',
    label: 'Chart, deleting a playlist',
    page: 'chart',
    saved: withPlaylist(),
    act: async () => {
      await listen();
      await click(TRASH);
      await click('.panel .icons .menu button', 1);
    },
  },
  {
    id: 'chart-search-none',
    label: 'Chart, search without matches',
    page: 'chart',
    saved: withChart(),
    act: async () => {
      await listen();
      (await find('.picker input')).focus();
      await fill('.picker input', 'zzz');
    },
  },
  {
    id: 'chart-no-tones',
    label: 'Chart, nothing to ask',
    page: 'chart',
    saved: { ...withChart({ parts: ['ext'] }), 'nt.charts': [{ ...CHART, bars: CHART.bars.slice(0, 4) }] },
    act: listen,
  },
  {
    id: 'chart-session',
    label: 'Chart, session',
    page: 'chart',
    saved: withChart(),
    act: async () => {
      await listen();
      (await charts()).startOrResume();
    },
  },
  {
    id: 'chart-results',
    label: 'Chart, results',
    page: 'chart',
    saved: withChart(),
    act: async () => {
      await listen();
      const c = await charts();
      const { intervalRound } = await import('./data');
      c.charts.summary = { ...intervalRound(), limit: { goal: 'loops', length: 2 }, early: false, activeMs: 60_000, chartId: CHART.id, title: CHART.title, part: 'A', ask: 'intervals', kinds: [], parts: ['3', '5', '7'], marks: { '0.0': { ms: 1240, misses: 0 }, '1.0': { ms: 1810, misses: 2 } } };
      c.charts.phase = 'done';
    },
  },
  {
    id: 'chart-results-bars',
    label: 'Chart, results on some bars',
    page: 'chart',
    saved: withChart({ range: [1, 3] }),
    act: async () => {
      await listen();
      const c = await charts();
      const { intervalRound } = await import('./data');
      c.charts.summary = { ...intervalRound(), limit: { goal: 'loops', length: 1 }, early: false, activeMs: 60_000, chartId: CHART.id, title: CHART.title, part: '2-4', ask: 'intervals', kinds: [], parts: ['3', '7'], marks: {} };
      c.charts.phase = 'done';
    },
  },
  { id: 'chart-chords', label: 'Chart, chords', page: 'chart', saved: withChart({ ask: 'chords' }), act: listen },
  { id: 'chart-chords-session', label: 'Chart, chords session', page: 'chart', saved: withChart({ ask: 'chords' }), notes: false, act: async () => void (await chartChords()) },
  {
    id: 'chart-chords-repeat',
    label: 'Chart, a chord note played twice',
    page: 'chart',
    saved: withChart({ ask: 'chords' }),
    notes: false,
    act: async () => {
      const play = await chartChords();
      play(48);
      play(48);
    },
  },
  {
    id: 'chart-chords-none',
    label: 'Chart, no such chord shape',
    page: 'chart',
    saved: withChart({ ask: 'chords' }),
    notes: false,
    act: async () => {
      const play = await chartChords();
      play(48);
      play(79);
    },
  },
  {
    id: 'chart-chords-results',
    label: 'Chart, chords results',
    page: 'chart',
    saved: withChart({ ask: 'chords' }),
    act: async () => {
      await listen();
      const c = await charts();
      const { intervalRound } = await import('./data');
      const chord = (name: string, i: number, ms: number) => ({ name, done: true, interrupted: false, ms, misses: i === 1 ? [{ midi: 47, outside: false }] : [] });
      c.charts.summary = {
        ...intervalRound(),
        history: ['Cm7', 'F7', 'Bb7/D', 'Ebmaj7'].map((n, i) => chord(n, i, 3200 + 500 * i)),
        kinds: ['m7', '7', '7', 'maj7'].map((n, i) => chord(n, i, 800 + 120 * i)),
        limit: { goal: 'loops', length: 1 },
        early: false,
        activeMs: 60_000,
        chartId: CHART.id,
        title: CHART.title,
        part: 'A',
        ask: 'chords',
        parts: [],
        marks: { '0.0': { ms: 3200, misses: 0 }, '1.0': { ms: 3700, misses: 1 } },
      };
      c.charts.phase = 'done';
      await click('.results .icon');
    },
  },
  { id: 'chart-none', label: 'Chart, none yet', page: 'chart', act: listen },
  { id: 'chart-new', label: 'Chart, new', page: 'chart', act: async () => (await charts()).editChart() },
  { id: 'chart-edit', label: 'Chart, editing', page: 'chart', saved: withChart(), act: async () => (await charts()).editChart(CHART) },
  {
    id: 'chart-discard',
    label: 'Chart, leaving changes',
    page: 'chart',
    saved: withChart(),
    act: async () => {
      const c = await charts();
      c.editChart(CHART);
      c.charts.draft!.chart.title = 'Turtle Waltz';
      await click('.editor .right button');
    },
  },
  { id: 'tuner', label: 'Tuner', page: 'fretboard', tuner: 12, act: tune },
  { id: 'tuner-in-tune', label: 'Tuner, in tune', page: 'fretboard', tuner: 1, act: tune },
  { id: 'tuner-quiet', label: 'Tuner, no note', page: 'fretboard', notes: false, act: tune },
  { id: 'tuner-no-input', label: 'Tuner, no input', page: 'fretboard', input: null, act: openTuner },

  { id: 'settings', label: 'Settings', page: 'settings', input: 'browser' },
  { id: 'settings-live', label: 'Settings, audio on', page: 'settings', changed: true, act: listen },
  {
    id: 'settings-live-hover',
    label: 'Settings, live view under the pointer',
    page: 'settings',
    clipping: true,
    act: async () => {
      await listen();
      await hover(await find('.scope canvas'));
    },
  },
  {
    id: 'settings-frozen',
    label: 'Settings, live view frozen',
    page: 'settings',
    act: async () => {
      await listen();
      await click('.scope button');
    },
  },
  { id: 'calibrate', label: 'Calibrate', page: 'settings', input: 'browser', act: calibrate() },
  { id: 'calibrate-silence', label: 'Calibrate, silence', page: 'settings', input: 'browser', act: calibrate({ phase: 'silence', waiting: false, progress: 0.4 }) },
  { id: 'calibrate-strings-next', label: 'Calibrate, open strings up next', page: 'settings', input: 'browser', act: calibrate({ phase: 'normal', strings: Array(6).fill(null) }) },
  { id: 'calibrate-strings', label: 'Calibrate, open strings', page: 'settings', input: 'browser', act: calibrate({ phase: 'normal', waiting: false, strings: ['heard', 'heard', null, null, null, null], note: 45 }) },
  { id: 'calibrate-soft', label: 'Calibrate, softly', page: 'settings', input: 'browser', act: calibrate({ phase: 'soft', waiting: false, strings: ['heard', 'skipped', 'heard', null, null, null], note: 50 }) },
  { id: 'calibrate-hand', label: 'Calibrate, hand noise', page: 'settings', input: 'browser', act: calibrate({ phase: 'hand', waiting: false, progress: 0.6 }) },
  { id: 'calibrate-working', label: 'Calibrate, testing settings', page: 'settings', input: 'browser', act: calibrate({ phase: 'working', progress: 0.3 }) },
  { id: 'calibrate-done', label: 'Calibrate, result', page: 'settings', input: 'browser', act: calibrate({ phase: 'done', result: CALIBRATED }) },
  { id: 'calibrate-same', label: 'Calibrate, nothing to change', page: 'settings', input: 'browser', act: calibrate({ phase: 'done', result: { ...CALIBRATED, changes: {}, before: CALIBRATED.after, clipped: false, tooQuiet: false } }) },
  { id: 'settings-silent', label: 'Settings, no sound yet', page: 'settings', helper: 'silent', act: listen },
  { id: 'settings-fake-helper', label: 'Settings, test helper', page: 'settings', fakeHelper: true },
  { id: 'settings-no-helper', label: 'Settings, helper not running', page: 'settings', helper: 'off' },
  { id: 'settings-connecting', label: 'Settings, connecting', page: 'settings', helper: 'hang', hold: [1500] },
  { id: 'settings-no-mic', label: 'Settings, microphone not allowed', page: 'settings', input: null, micNames: false },
  { id: 'settings-no-detector', label: 'Settings, loading', page: 'settings', input: 'browser', detector: 'hang' },
  {
    id: 'settings-colors',
    label: 'Settings, custom colors',
    page: 'settings',
    input: 'browser',
    colorModel: 'hsl',
    hold: [1500],
    act: async () => {
      await click('.theme.custom');
      await click('.heat .opts button', 1);
      await click('.colors .swatch', 1);
      await click('.heat-custom .swatch', 2);
      await click('.editor .actions > button');
    },
  },
  {
    id: 'settings-colors-rgb',
    label: 'Settings, RGB colors',
    page: 'settings',
    input: 'browser',
    colorModel: 'rgb',
    clipboard: false,
    act: async () => {
      await click('.theme.custom');
      await click('.colors .swatch', 1);
      await click('.editor .actions > button');
    },
  },

  { id: 'stats', label: 'Stats', page: 'account', synced: { customBoxes: true }, act: pointAtBoard },
  { id: 'stats-square', label: 'Stats, one square', page: 'account', user: true, act: pinSquare },
  {
    id: 'stats-days',
    label: 'Stats, by day',
    page: 'account',
    user: true,
    act: async () => {
      await click(`${VIEW} button`, 5);
      await wait(100);
      await pointAtBoard();
    },
  },
  {
    id: 'stats-accuracy',
    label: 'Stats, accuracy',
    page: 'account',
    user: true,
    synced: board({ colorBy: 'accuracy' }),
    act: pinSquare,
  },
  {
    id: 'stats-accuracy-box',
    label: 'Stats, accuracy by day',
    page: 'account',
    user: true,
    synced: board({ colorBy: 'accuracy' }),
    act: async () => {
      await click(`${VIEW} button`, 5);
      await wait(100);
      await pointAtBoard();
    },
  },
  {
    id: 'stats-one-fret',
    label: 'Stats, custom shape',
    page: 'account',
    user: true,
    synced: { customBoxes: true },
    act: async () => {
      await click('.stats .custom > button');
      await wait(50);
      const dot = await find('.stats svg .mean-dot');
      await hover(dot, dot.closest('svg')!);
    },
  },
  { id: 'stats-one-try', label: 'Stats, one try', page: 'account', synced: { customBoxes: true }, history: 'one', act: pointAtBoard },
  { id: 'stats-one-try-square', label: 'Stats, one try of a square', page: 'account', history: 'one', act: pinSquare },
  {
    id: 'stats-overall',
    label: 'Stats, Overall',
    page: 'account',
    user: true,
    act: async () => {
      const dot = await find('.stats svg .session-dot');
      await hover(dot, dot.closest('svg')!);
    },
  },
  {
    id: 'stats-overall-days',
    label: 'Stats, Overall by day',
    page: 'account',
    user: true,
    act: async () => {
      await click('.stats .pickers .seg:nth-of-type(2) button', 2);
      const dot = await find('.stats svg .session-dot');
      await hover(dot, dot.closest('svg')!);
    },
  },
  {
    id: 'stats-intervals',
    label: 'Stats, Intervals',
    page: 'account',
    user: true,
    act: () => pointAtShape(),
  },
  {
    id: 'stats-intervals-days',
    label: 'Stats, Intervals by day',
    page: 'account',
    user: true,
    act: async () => {
      await click(`${VIEW} button`, 5);
      await pointAtShape();
    },
  },
  {
    id: 'stats-intervals-accuracy',
    label: 'Stats, Intervals by accuracy',
    page: 'account',
    user: true,
    synced: board({ colorBy: 'accuracy' }),
    act: () => pointAtShape(true),
  },
  {
    id: 'stats-intervals-split',
    label: 'Stats, Intervals split by name',
    page: 'account',
    user: true,
    synced: board({ splitSpellings: true }),
    act: () => pointAtShape(),
  },
  {
    id: 'stats-chords',
    label: 'Stats, Chords',
    page: 'account',
    user: true,
    act: async () => {
      await click(`${VIEW} button`, 2);
      await click('button[data-shape].known, button[data-shape].learning');
    },
  },
  {
    id: 'stats-intervals-empty',
    label: 'Stats, no Intervals answers',
    page: 'account',
    history: 'none',
    act: () => click(`${VIEW} button`, 1),
  },

  { id: 'login', label: 'Sign in', page: 'login' },
  { id: 'login-mismatch', label: "Sign in, passwords don't match", page: 'login', act: () => register('password2') },
  { id: 'offline', label: 'Fretboard, server not answering', page: 'fretboard', user: true, api: { 'GET /api/me': { status: 500, body: {} } } },
  { id: 'account-settings', label: 'Account Settings', page: 'account-settings', user: true },
  { id: 'account-one-instrument', label: 'Account Settings, one instrument', page: 'account-settings', user: true, synced: { instruments: ['guitar'] } },
  {
    id: 'account-locked',
    label: 'Account Settings, session running',
    page: 'account-settings',
    user: true,
    act: async () => {
      (await fretboard()).fret.phase = 'running';
    },
  },
  {
    id: 'account-locked-intervals',
    label: 'Account Settings, intervals session running',
    page: 'account-settings',
    user: true,
    act: async () => {
      (await intervals()).drill.phase = 'running';
    },
  },
  {
    id: 'account-locked-chords',
    label: 'Account Settings, chords session running',
    page: 'account-settings',
    user: true,
    act: async () => {
      (await chords()).chords.phase = 'running';
    },
  },
  {
    id: 'account-locked-chart',
    label: 'Account Settings, chart session running',
    page: 'account-settings',
    user: true,
    act: async () => {
      (await charts()).charts.phase = 'running';
    },
  },
  {
    id: 'account-password',
    label: 'Update Password',
    page: 'account-settings',
    user: true,
    act: () => click('.setting button:not([aria-pressed]):not(.danger-fill)'),
  },
  { id: 'account-password-done', label: 'Update Password, done', page: 'account-settings', user: true, act: changePassword },
  { id: 'account-reset', label: 'Reset Account', page: 'account-settings', user: true, act: () => click('.setting .danger-fill') },
];

/** Where error texts show. The preview puts the text there itself, since most can't be brought about here. */
const ERROR_SCENES: (Scene & { api?: never; at?: string })[] = [
  {
    id: 'error-audio',
    label: 'Audio error',
    page: 'fretboard',
    act: async (error) => {
      const { audio } = await engine();
      audio.error = error;
      audio.status = 'error';
    },
  },
  {
    id: 'error-login',
    label: 'Sign in, refused',
    page: 'login',
    at: 'POST /api/login',
    act: async () => {
      await fill('form:nth-of-type(2) input', 'turtle');
      await fill('form:nth-of-type(2) input', 'password1', 1);
      ((await find('form', 1)) as HTMLFormElement).requestSubmit();
    },
  },
  { id: 'error-register', label: 'Register, refused', page: 'login', at: 'POST /api/register', act: () => register('password1') },
  { id: 'error-password', label: 'Update Password, refused', page: 'account-settings', user: true, at: 'POST /api/account/password', act: changePassword },
  { id: 'error-calibrate', label: 'Calibrate, error', page: 'settings', input: 'browser', act: (error) => calibrate({ phase: 'error', error })() },
  { id: 'error-intervals', label: 'Intervals, failed', page: 'intervals', user: true, at: 'GET /api/answers' },
  { id: 'error-chords', label: 'Chords, failed', page: 'chords', user: true, at: 'GET /api/answers' },
  {
    id: 'error-interval-steps',
    label: 'Stats, Intervals failed',
    page: 'account',
    user: true,
    at: 'GET /api/answers',
    act: () => click(`${VIEW} button`, 1),
  },
  { id: 'error-tallies', label: 'Stats, failed', page: 'account', user: true, at: 'GET /api/answers' },
];

/** The error scene for a text no other scene has, by the code it comes from. */
export function errorScene({ file, fn }: Pick<Item, 'file' | 'fn'>): string | null {
  if (file.startsWith('web/src/lib/audio/')) return 'error-audio';
  if (file === 'web/src/lib/intervals.svelte.ts') return 'error-intervals';
  if (file === 'web/src/lib/chords.svelte.ts') return 'error-chords';
  if (file === 'web/src/lib/calibration.svelte.ts') return 'error-calibrate';
  if (file === 'web/src/lib/api.ts') return 'error-login';
  if (file !== 'worker/index.ts') return null;
  switch (fn) {
    case 'register':
    case 'validateCredentials':
      return 'error-register';
    case 'validatePassword':
    case 'reauthenticate':
      return 'error-password';
    case 'intervalSteps':
      return 'error-interval-steps';
    case 'requireUser':
    case 'answers':
    case 'instrumentParam':
    case 'fretboardTallies':
      return 'error-tallies';
    case 'intervals':
      return 'error-intervals';
    // The page drops these errors, so nobody sees them.
    case 'sync':
    case 'putSettings':
    case 'route':
      return null;
    default:
      return 'error-login';
  }
}

export function sceneFor(id: string, error: string): Scene {
  const scene = SCENES.find((s) => s.id === id);
  if (scene) return scene;
  const { at, ...e } = ERROR_SCENES.find((s) => s.id === id)!;
  return at ? { ...e, api: { [at]: { status: 400, body: { error } } } } : e;
}
export const sceneLabel = (id: string) => [...SCENES, ...ERROR_SCENES].find((s) => s.id === id)?.label ?? id;
