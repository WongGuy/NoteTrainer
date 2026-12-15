// The Fretboard drill: one-minute rounds of single notes inside a box on the
// neck. Every answer updates its square's rolling stats (newest 30 tries). The
// first round asks every note in the box equally often; "Go again" weights the
// bag toward the notes that are slow or missed.

import { DrillEngine, shuffle, type Rng } from './drill';
import { DrillSession } from './session.svelte';
import { audio } from './audio/engine.svelte';
import { account } from './account.svelte';
import { api } from './api';
import { synced, updateSynced } from './settings.svelte';
import { flush, guestAttempts, queueAttempt, queueSegment } from './sync';
import {
  boxPitchClasses,
  cellForMidi,
  cellKey,
  evenCounts,
  latest,
  spellings,
  statsByPitchClass,
  summarize,
  summarizeRound,
  weightedCounts,
  type CellStats,
  type FretBox,
  type FretTry,
  type RoundSummary,
} from '../../../shared/fretboard';
import { mod12, pitchClass } from '../../../shared/theory';
import type { AttemptRecord, DrillConfig, FretboardConfig, FretboardHistory } from '../../../shared/types';

export const ROUND_MS = 60_000;
/** A note picked just before time ran out still counts if it is detected a moment later. */
const GRACE_MS = 150;

export const fret = $state({
  phase: 'idle' as 'idle' | 'running' | 'done',
  /** The current round's bag is weighted by the stats (every round after the first). */
  weighted: false,
  msLeft: ROUND_MS,
  summary: null as RoundSummary | null,
  previous: null as RoundSummary | null,
  /** Rolling stats per square, keyed by cellKey(string, fret). */
  cells: {} as Record<string, CellStats>,
  /** The square just answered, so the board can flash it. */
  flash: null as { key: string; seq: number } | null,
  loadError: '',
});

/** Newest tries per square (at most STATS_WINDOW each). */
const tries = new Map<string, FretTry[]>();
/** The box as it was when the round started (it can't change mid-round). */
let roundBox: FretBox = { ...synced.settings.fretboard.box };
let roundAnswers: AttemptRecord[] = [];

export function fretConfig(): FretboardConfig {
  return synced.settings.fretboard;
}

export function setFretboard(patch: Partial<FretboardConfig>) {
  updateSynced({ fretboard: { ...fretConfig(), ...patch } });
}

/** The notes of a box as drill roots: each pitch class under the names it may be shown as. */
function drillFor(box: FretBox, cfg: FretboardConfig): DrillConfig {
  return { roots: boxPitchClasses(box).flatMap((pc) => spellings(pc, cfg.spelling)), intervals: ['1'] };
}

/** Each note PER_NOTE times (first round) or weighted by its stats; repeats back to back are fine. */
function makeBag(roots: string[], _lastPc: number | null, rng: Rng): string[] {
  const names = new Map<number, string[]>();
  for (const r of roots) {
    const pc = pitchClass(r);
    names.set(pc, [...(names.get(pc) ?? []), r]);
  }
  const pcs = [...names.keys()];
  const counts = fret.weighted ? weightedCounts(pcs, statsByPitchClass(roundBox, tries)) : evenCounts(pcs);
  const bag: string[] = [];
  for (const [pc, n] of counts) {
    const options = names.get(pc)!;
    for (let i = 0; i < n; i++) bag.push(options[Math.floor(rng() * options.length)]);
  }
  shuffle(bag, rng);
  return bag;
}

function setTries(list: readonly FretTry[]) {
  tries.clear();
  for (const t of list) {
    const k = cellKey(t.string, t.fret);
    const seen = tries.get(k) ?? [];
    if (!seen.some((s) => s.at === t.at)) tries.set(k, [...seen, t]);
  }
  for (const [k, l] of tries) tries.set(k, latest(l));
  fret.cells = Object.fromEntries([...tries].map(([k, l]) => [k, summarize(l)]));
}

function addTry(t: FretTry) {
  const k = cellKey(t.string, t.fret);
  const list = latest([...(tries.get(k) ?? []), t]);
  tries.set(k, list);
  fret.cells[k] = summarize(list);
}

function toTry(a: AttemptRecord): FretTry {
  return { string: a.string!, fret: a.fret!, at: a.at, ms: a.responseMs, interrupted: a.interrupted, wrong: a.wrong.length };
}

function onAttempt(a: AttemptRecord) {
  queueAttempt(a);
  roundAnswers.push(a);
  if (a.string == null || a.fret == null) return;
  addTry(toTry(a));
  fret.flash = { key: cellKey(a.string, a.fret), seq: (fret.flash?.seq ?? 0) + 1 };
}

export const board = new DrillSession(
  () =>
    new DrillEngine(drillFor(roundBox, fretConfig()), {
      source: audio.info?.kind ?? 'browser',
      mode: 'fretboard',
      makeBag,
      // The right note, in an octave the box holds: the octave says which square was played.
      judge: (midi, target) => {
        if (mod12(midi) !== target.pc) return null;
        const c = cellForMidi(roundBox, midi);
        return c ? { string: c.string, fret: c.fret } : null;
      },
      segmentInfo: () => ({ box: { ...roundBox } }),
      onAttempt,
      onSegment: queueSegment,
    }),
  {
    accepts: (ev) => {
      if (fret.phase !== 'running') return false;
      if (board.engine.activeMs(ev.pluckMs) > ROUND_MS) {
        endRound();
        return false;
      }
      return true;
    },
    wrongNote: (midi, target) => (mod12(midi) === target.pc ? 'outside the box' : undefined),
  },
);

/** What the Fretboard page's stage shows. */
export const boardView = board.view;

/** Start a round ("Go again" after a round weights the bag), or resume one cut short by lost audio. */
export function startOrResume() {
  if (fret.phase === 'running') {
    if (board.view.paused) board.togglePause();
    return;
  }
  fret.weighted = fret.phase === 'done';
  roundBox = { ...fretConfig().box };
  roundAnswers = [];
  board.engine.setConfig(drillFor(roundBox, fretConfig()), performance.now()); // fresh bag, queue and segment
  board.resetSession();
  board.start();
  fret.phase = 'running';
  fret.msLeft = ROUND_MS;
}

function endRound() {
  if (fret.phase !== 'running') return;
  board.suspend();
  fret.phase = 'done';
  fret.msLeft = 0;
  fret.previous = fret.summary;
  fret.summary = summarizeRound(roundAnswers, board.engine.session.wrong, fret.weighted);
}

setInterval(() => {
  if (fret.phase !== 'running' || !board.hasEngine) return;
  const used = board.engine.activeMs(performance.now());
  fret.msLeft = Math.max(0, ROUND_MS - used);
  if (used >= ROUND_MS + GRACE_MS) endRound();
}, 100);

/** The account whose history `tries` holds (undefined: not loaded). */
let loadedFor: string | null | undefined;

/** Load the squares' history: from the server for an account, from this tab for a guest. */
export async function loadHistory() {
  const who = account.user;
  if (loadedFor === who) return;
  loadedFor = who;
  fret.loadError = '';
  const local = [...tries.values()].flat();
  if (!who) {
    setTries([...guestAttempts().filter((a) => a.mode === 'fretboard' && a.string != null).map(toTry), ...local]);
    return;
  }
  try {
    await flush(); // include answers still waiting to be sent
    const res = await api<FretboardHistory>('GET', '/api/fretboard');
    if (account.user !== who) return;
    // Keep answers made while the request was out.
    setTries([...res.tries, ...[...tries.values()].flat()]);
  } catch (e) {
    if (account.user === who) {
      loadedFor = undefined;
      fret.loadError = (e as Error).message;
    }
  }
}

/** Signed in or out: the stats and rounds shown belong to the new account (or to no one). */
export function fretboardAccountChanged() {
  if (board.hasEngine) {
    board.suspend();
    board.engine.newSegment();
    board.resetSession();
  }
  fret.phase = 'idle';
  fret.weighted = false;
  fret.summary = null;
  fret.previous = null;
  fret.flash = null;
  tries.clear();
  fret.cells = {};
  loadedFor = undefined;
  void loadHistory();
}
