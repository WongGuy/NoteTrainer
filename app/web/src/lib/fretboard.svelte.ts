// The Fretboard drill: timed rounds (1, 3 or 5 minutes), rounds of a set number
// of right notes, or an endless session of
// single notes inside a box on the neck. Every answer updates its square's
// rolling stats (newest 30 tries). Every bag, timed or endless and the first one
// included, is weighted by those stats as they stand when the bag is drawn,
// toward the notes that are slow or missed (with no history yet, that is an
// even bag). Ending from the pause screen shows the results so far.

import { DrillEngine, arrangeNoRepeats, type Rng } from './drill';
import { DrillSession } from './session.svelte';
import { audio } from './audio/engine.svelte';
import { account } from './account.svelte';
import { api } from './api';
import { drillSettings, instrument, updateInstrument } from './settings.svelte';
import { INSTRUMENTS, type InstrumentId } from '../../../shared/instruments';
import { clearGuestMode, flush, guestAttempts, queueAttempt, queueSegment } from './sync';
import {
  PER_NOTE,
  boxSize,
  cellForMidi,
  cellKey,
  cellTries,
  drillPitchClasses,
  fitBox,
  latest,
  latestPerSize,
  shapeBox,
  spelledCounts,
  spelledKey,
  spellings,
  statsBySpelling,
  validBox,
  summarize,
  summarizeRound,
  type BoxShape,
  type CellStats,
  type FretBox,
  type FretTry,
  type RoundEvent,
  type RoundSummary,
  type Spelling,
} from '../../../shared/fretboard';
import { mod12, pitchClass } from '../../../shared/theory';
import { boxShape, fretCount, roundLimit, type AttemptRecord, type DrillConfig, type FretboardConfig, type FretboardHistory, type RoundLimit } from '../../../shared/types';

/** A round's time limit, or null for a notes or endless session. */
export function roundMs(limit: RoundLimit): number | null {
  return limit.goal === 'time' ? limit.length * 60_000 : null;
}

/** A round's number of right notes, or null for a timed or endless session. */
export function noteGoal(limit: RoundLimit): number | null {
  return limit.goal === 'notes' ? limit.length : null;
}

/** A finished round or session: the summary plus how it ran. */
export type RoundResult = RoundSummary & {
  limit: RoundLimit;
  /** Ended from the pause screen before the time was up or the notes were played (always, for endless). */
  early: boolean;
  /** Time spent playing (pauses left out). */
  activeMs: number;
  /** The box and note set the round was played with. */
  box: FretBox;
  spelling: Spelling;
  instrument: InstrumentId;
};
/** A note picked just before time ran out still counts if it is detected a moment later. */
const GRACE_MS = 150;

export const fret = $state({
  phase: 'idle' as 'idle' | 'running' | 'done',
  /** The current (or last) round's limit, fixed when it starts. */
  limit: { goal: 'time', length: 1 } as RoundLimit,
  /** Right notes so far in the round. */
  right: 0,
  /** Time left in a timed round. */
  msLeft: 60_000,
  /** Time played so far (shown by endless sessions). */
  msPlayed: 0,
  summary: null as RoundResult | null,
  /** Rolling stats per square, both names pooled, keyed by cellKey(string, fret). */
  cells: {} as Record<string, CellStats>,
  /** Rolling stats per square and name asked (A# and Bb apart), keyed by spelledKey(string, fret, name). */
  spelled: {} as Record<string, CellStats>,
  /** Goes up whenever the tries kept change, so the Stats page can recount (see statsForSize). */
  version: 0,
  /** The square just answered, so the board can flash it. */
  flash: null as { key: string; seq: number } | null,
  loadError: '',
});

/** Newest tries per square and name asked, keyed by spelledKey (at most STATS_WINDOW of each box size), on `boardInstrument`. */
const tries = new Map<string, FretTry[]>();
/** The instrument whose squares `tries` and `fret.cells` hold. */
let boardInstrument: InstrumentId = instrument();
const boardTuning = () => INSTRUMENTS[boardInstrument].tuning;
/** The box as it was when the round started (it can't change mid-round). */
let roundBox: FretBox = { ...drillSettings().fretboard.box };
let roundSpelling: Spelling = drillSettings().fretboard.spelling;
/** Every right and wrong note of the round, for its results. */
let roundEvents: RoundEvent[] = [];

/** The current instrument's fretboard choices. */
export function fretConfig(): FretboardConfig {
  return drillSettings().fretboard;
}

export function setFretboard(patch: Partial<FretboardConfig>) {
  const next = { ...fretConfig(), ...patch };
  // Fewer frets shown: slide the box back onto the board.
  updateInstrument({ fretboard: { ...next, box: fitBox(next.box, fretCount(next, instrument())) } });
}

/**
 * Switch the box to a preset size, or back to the last custom box. The box
 * keeps its place where it can; leaving Custom saves the box for next time.
 */
export function setBoxShape(shape: BoxShape) {
  const cfg = fretConfig();
  const from = boxShape(cfg);
  if (shape === from) return;
  const inst = instrument();
  const { tuning, defaultBox } = INSTRUMENTS[inst];
  const frets = fretCount(cfg, inst);
  const customBox = from === 'custom' ? cfg.box : cfg.customBox;
  let box: FretBox | null;
  if (shape === 'custom') {
    const saved = fitBox(customBox ?? defaultBox, frets);
    box = validBox(saved, tuning, frets) ? saved : cfg.box;
  } else {
    box = shapeBox(cfg.box, shape, tuning, frets);
  }
  if (box) setFretboard({ shape, box, customBox });
}

/** The notes of a box as drill roots: each pitch class asked, under the names it may be shown as. */
function drillFor(box: FretBox, cfg: FretboardConfig, tuning: readonly number[]): DrillConfig {
  return { roots: drillPitchClasses(box, cfg.spelling, tuning).flatMap((pc) => spellings(pc, cfg.spelling)), intervals: ['1'] };
}

/** The box holds at least one note the chosen note set asks. */
export function canStart(cfg: FretboardConfig = fretConfig(), inst: InstrumentId = instrument()): boolean {
  return drillPitchClasses(cfg.box, cfg.spelling, INSTRUMENTS[inst].tuning).length > 0;
}

/**
 * PER_NOTE copies per note on average, weighted by the running stats of each
 * name in boxes of the round box's size (a slow B♭ comes up more as B♭),
 * ordered so the same note (under either spelling) never comes twice in a row.
 */
function makeBag(roots: string[], lastPc: number | null, rng: Rng): string[] {
  // Only answers from boxes of this size, whatever the Data option shows.
  const size = boxSize(roundBox);
  const sameSize = new Map([...tries].map(([k, l]) => [k, l.filter((t) => t.size === size)]));
  const counts = spelledCounts(roots, statsBySpelling(roundBox, sameSize, boardTuning()), PER_NOTE, lastPc, rng);
  const bag = [...counts].flatMap(([name, n]) => Array<string>(n).fill(name));
  return arrangeNoRepeats(bag, pitchClass, lastPc, rng);
}

/** The tries the squares show, under the Data option: those in a box the size of the current one, or all. */
function shown(list: readonly FretTry[]): FretTry[] {
  const cfg = fretConfig();
  if ((cfg.data ?? 'size') === 'all') return [...list];
  const size = boxSize(fret.phase === 'running' ? roundBox : cfg.box);
  return list.filter((t) => t.size === size);
}

const cellStats = (string: number, fretNo: number) => summarize(shown(cellTries(string, fretNo, tries, boardTuning())));

/** Recount every square from the tries kept, as the Data option and box size now ask. */
export function refreshStats() {
  fret.spelled = Object.fromEntries([...tries].map(([k, l]) => [k, summarize(shown(l))]));
  const squares = new Map([...tries.values()].flat().map((t) => [cellKey(t.string, t.fret), t]));
  fret.cells = Object.fromEntries([...squares].map(([k, t]) => [k, cellStats(t.string, t.fret)]));
  fret.version++;
}

/**
 * Every square's stats from tries in boxes of one size since `since` (whatever
 * the Data option), for the Stats page. The tries kept are each square's newest,
 * so those since a time are its newest in that time. Read fret.version to stay current.
 */
export function statsForSize(
  size: string,
  since = 0,
): { cells: Record<string, CellStats>; spelled: Record<string, CellStats> } {
  const sized = new Map(
    [...tries]
      .map(([k, l]) => [k, l.filter((t) => t.size === size && t.at >= since)] as [string, FretTry[]])
      .filter(([, l]) => l.length > 0),
  );
  const squares = new Map([...sized.values()].flat().map((t) => [cellKey(t.string, t.fret), t]));
  return {
    spelled: Object.fromEntries([...sized].map(([k, l]) => [k, summarize(l)])),
    cells: Object.fromEntries(
      [...squares].map(([k, t]) => [k, summarize(cellTries(t.string, t.fret, sized, boardTuning()))]),
    ),
  };
}

/** Every box size with tries kept. Read fret.version to stay current. */
export function sizesPlayed(): string[] {
  return [...new Set([...tries.values()].flat().flatMap((t) => (t.size ? [t.size] : [])))];
}

function setTries(list: readonly FretTry[]) {
  tries.clear();
  for (const t of list) {
    const k = spelledKey(t.string, t.fret, t.name);
    const seen = tries.get(k) ?? [];
    if (!seen.some((s) => s.at === t.at)) tries.set(k, [...seen, t]);
  }
  for (const [k, l] of tries) tries.set(k, latestPerSize(l));
  refreshStats();
}

function addTry(t: FretTry) {
  const k = spelledKey(t.string, t.fret, t.name);
  const list = latestPerSize([...(tries.get(k) ?? []), t]);
  tries.set(k, list);
  fret.spelled[k] = summarize(shown(list));
  fret.cells[cellKey(t.string, t.fret)] = cellStats(t.string, t.fret);
  fret.version++;
}

function toTry(a: AttemptRecord): FretTry {
  return {
    string: a.string!,
    fret: a.fret!,
    name: a.root,
    at: a.at,
    ms: a.responseMs,
    interrupted: a.interrupted,
    wrong: a.wrong.length,
    ...(a.box ? { size: boxSize(a.box) } : {}),
  };
}

function onAttempt(a: AttemptRecord) {
  queueAttempt(a);
  if (a.string == null || a.fret == null) return;
  addTry(toTry(a));
  fret.flash = { key: cellKey(a.string, a.fret), seq: (fret.flash?.seq ?? 0) + 1 };
}

export const board = new DrillSession(
  () =>
    new DrillEngine(drillFor(roundBox, fretConfig(), boardTuning()), {
      source: audio.info?.kind ?? 'browser',
      mode: 'fretboard',
      instrument: boardInstrument,
      makeBag,
      // The right note, in an octave the box holds: the octave says which square was played.
      // Each answer also keeps the box it was played in.
      judge: (midi, target) => {
        if (mod12(midi) !== target.pc) return null;
        const c = cellForMidi(roundBox, midi, boardTuning());
        return c ? { string: c.string, fret: c.fret, box: { ...roundBox } } : null;
      },
      segmentInfo: () => ({ box: { ...roundBox } }),
      onAttempt,
      onSegment: queueSegment,
    }),
  {
    accepts: (ev) => {
      if (fret.phase !== 'running') return false;
      const limit = roundMs(fret.limit);
      if (limit != null && board.engine.activeMs(ev.pluckMs) > limit) {
        endRound(false);
        return false;
      }
      return true;
    },
    wrongNote: (midi, target) => (mod12(midi) === target.pc ? 'outside target box' : undefined),
    onOutcome: (out, ev) => {
      const t = board.engine.activeMs(ev.pluckMs);
      if (out.kind === 'correct') {
        const a = out.attempt;
        roundEvents.push({ t, name: a.root, midi: a.midi ?? 0, ok: true, ms: a.responseMs, interrupted: a.interrupted });
        fret.right++;
        const goal = noteGoal(fret.limit);
        if (goal != null && fret.right >= goal) endRound(false);
      } else if (out.kind === 'wrong') {
        roundEvents.push({ t, name: out.target.root, midi: out.midi, ok: false });
      }
    },
  },
);

/** What the Fretboard page's stage shows. */
export const boardView = board.view;

/**
 * Start a round or endless session, or resume one cut short by lost audio.
 */
export function startOrResume() {
  if (fret.phase === 'running') {
    if (board.view.paused) board.togglePause();
    return;
  }
  if (!canStart() || boardInstrument !== instrument()) return;
  fret.limit = roundLimit(fretConfig());
  fret.right = 0;
  roundBox = { ...fretConfig().box };
  roundSpelling = fretConfig().spelling;
  roundEvents = [];
  board.engine.setInstrument(boardInstrument);
  board.engine.setConfig(drillFor(roundBox, fretConfig(), boardTuning()), performance.now()); // fresh bag, queue and segment
  board.resetSession();
  board.start();
  fret.phase = 'running';
  fret.msLeft = roundMs(fret.limit) ?? 0;
  fret.msPlayed = 0;
}

/** End the round or session now (from the pause screen) and show its results. */
export function endSession() {
  endRound(true);
}

function endRound(early: boolean) {
  if (fret.phase !== 'running') return;
  board.suspend();
  if (fret.right === 0) {
    // No right notes (so nothing saved): no results, back to the page as first opened.
    fret.phase = 'idle';
    fret.summary = null;
    fret.msLeft = 0;
    fret.msPlayed = 0;
    board.resetSession();
    return;
  }
  const limit = roundMs(fret.limit);
  const played = board.engine.activeMs(performance.now());
  fret.phase = 'done';
  fret.msLeft = 0;
  fret.msPlayed = limit == null ? played : Math.min(played, limit);
  fret.summary = {
    ...summarizeRound(roundEvents, fret.msPlayed),
    limit: fret.limit,
    early: early || fret.limit.goal === 'endless',
    activeMs: fret.msPlayed,
    box: { ...roundBox },
    spelling: roundSpelling,
    instrument: boardInstrument,
  };
}

setInterval(() => {
  if (fret.phase !== 'running' || !board.hasEngine) return;
  const used = board.engine.activeMs(performance.now());
  fret.msPlayed = used;
  const limit = roundMs(fret.limit);
  if (limit == null) return;
  fret.msLeft = Math.max(0, limit - used);
  if (used >= limit + GRACE_MS) endRound(false);
}, 100);

/** The account and instrument whose history `tries` holds (undefined: not loaded). */
let loadedFor: string | undefined;

/** Load the current instrument's squares' history: from the server for an account, from this tab for a guest. */
export async function loadHistory() {
  const who = account.user;
  const inst = instrument();
  const key = `${who ?? ''}|${inst}`;
  if (loadedFor === key) return;
  if (inst !== boardInstrument) {
    clearBoard();
    boardInstrument = inst;
  }
  loadedFor = key;
  fret.loadError = '';
  const local = [...tries.values()].flat();
  if (!who) {
    const mine = (a: AttemptRecord) => a.mode === 'fretboard' && a.string != null && (a.instrument ?? 'guitar') === inst;
    setTries([...guestAttempts().filter(mine).map(toTry), ...local]);
    return;
  }
  try {
    await flush(); // include answers still waiting to be sent
    const res = await api<FretboardHistory>('GET', `/api/fretboard?instrument=${inst}`);
    if (account.user !== who || instrument() !== inst) return;
    // Keep answers made while the request was out.
    setTries([...res.tries, ...[...tries.values()].flat()]);
  } catch (e) {
    if (account.user === who && instrument() === inst) {
      loadedFor = undefined;
      fret.loadError = `Couldn't load your fretboard history: ${(e as Error).message}`;
    }
  }
}

/** Back to a fresh, empty board: no round, no results, no square stats. */
function clearBoard() {
  if (board.hasEngine) {
    board.suspend();
    board.engine.newSegment();
    board.resetSession();
  }
  fret.phase = 'idle';
  fret.summary = null;
  fret.flash = null;
  tries.clear();
  fret.cells = {};
  fret.spelled = {};
  fret.version++;
}

/** Signed in or out: the stats and rounds shown belong to the new account (or to no one). */
export function fretboardAccountChanged() {
  clearBoard();
  loadedFor = undefined;
  void loadHistory();
}

/** The instrument changed: its own board, stats and rounds. */
export function fretboardInstrumentChanged() {
  if (instrument() === boardInstrument) return;
  void loadHistory();
}

/**
 * Guests only: erase the current instrument's fretboard answers kept in this tab,
 * so the squares, the bag weights and the round results all start over.
 * Chord-tone answers and the other instrument's stay.
 */
export function resetGuestFretboard() {
  if (account.user || fret.phase === 'running') return;
  clearGuestMode('fretboard', boardInstrument);
  clearBoard();
}
