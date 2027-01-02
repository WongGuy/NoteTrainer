// The Chords drill: a mix of chord shapes, each coming back as it is about to be
// forgotten, with new ones while there is room (shared/chordSrs.ts). With chords picked
// it is only those, or those with the others added. A chord shows the intervals on its
// strings; the player finds the frets. What it is graded on is how that went, so it
// is shown only once they are stuck.

import { ai } from '../../../shared/ai';
import { Ways } from '../../../shared/chordWays';
import { DrillEngine, type QueueItem } from './drill';
import { DrillSession } from './session.svelte';
import { audio } from './audio/engine.svelte';
import { account } from './account.svelte';
import { loadAnswers } from './answers';
import { GRACE_MS, roundMs } from './fretboard.svelte';
import { MAP_ORDER } from './chordMap';
import { chordSettings, load, save, updateSynced } from './settings.svelte';
import { OCTAVE_LABEL } from './labels';
import { queueAttempt, queueSegment } from './sync';
import { INSTRUMENTS } from '../../../shared/instruments';
import { chordName, chordShape, drawVoicing, octaveUp, type ChordShape, type Voicing } from '../../../shared/chordShapes';
import { MIX_SHAPES, TREE, treeChord, type TreeChord } from '../../../shared/chordTree';
import { ChordDeck, ChordQueue, SRS, chordDeck, chordTry, srsDay, type ChordTry } from '../../../shared/chordSrs';
import { summarizeRound, type HistoryNote, type RoundEvent, type RoundSummary } from '../../../shared/fretboard';
import { ROOTS, mod12 } from '../../../shared/theory';
import { DEFAULT_CHORDS, askedRoots, isOpenEnded, rootChoice, roundLimit, type ChordsConfig, type DrillConfig, type RoundLimit } from '../../../shared/types';

/** Chords on screen: the one to play and the two after it. */
const AHEAD = 3;
const INSTRUMENT = 'guitar';
const { tuning } = INSTRUMENTS[INSTRUMENT];
const tz = new Date().getTimezoneOffset();

/** `history` lists chords, not notes. */
export type ChordsResult = RoundSummary & {
  limit: RoundLimit;
  /** Ended from the pause screen. */
  early: boolean;
  /** Time spent playing (pauses left out). */
  activeMs: number;
  /** What the session was played with. */
  config: ChordsConfig;
  /** Each kind of chord played, with its time per note. */
  kinds: HistoryNote[];
};

export const chords = $state({
  phase: 'idle' as 'idle' | 'running' | 'done',
  /** The current (or last) session's limit, fixed when it starts. */
  limit: roundLimit(DEFAULT_CHORDS),
  /** Chords finished. */
  done: 0,
  /** Time left in a timed session. */
  msLeft: 0,
  /** Time played so far. */
  msPlayed: 0,
  summary: null as ChordsResult | null,
  loadError: '',
  /** The history is in: without it every chord would look new. */
  loaded: false,
});

/** Every try, oldest first. */
let tries = $state.raw<ChordTry[]>([]);
/** The time the page last looked at the clock: a new day brings other chords. */
let now = $state(Date.now());
setInterval(() => {
  const at = Date.now();
  if (srsDay(at, tz) !== srsDay(now, tz)) now = at;
}, 30_000);

/** The shapes never asked. */
let skipped = $derived<ReadonlySet<string>>(new Set(chordSettings().skip));
export const isSkipped = (id: string): boolean => skipped.has(id);
export function skip(ids: readonly string[], on: boolean) {
  const others = (chordSettings().skip ?? []).filter((s) => !ids.includes(s));
  setChords({ skip: on ? [...others, ...ids] : others });
}
const toAsk = (): ChordShape[] => MIX_SHAPES.filter((s) => !skipped.has(s.id));

/** The chords picked on the map. Kept on this computer, and only for the day they were picked. */
interface Picks {
  day: number;
  ids: string[];
  /** The mix takes turns with them. */
  others: boolean;
}
const PICKS = 'nt.chordPicks';
const picks = $state<Picks>({ day: -Infinity, ids: [], others: false, ...load<Partial<Picks>>(PICKS, {}) });
let pickedToday = $derived(picks.day === srsDay(now, tz) ? MAP_ORDER.filter((c) => picks.ids.includes(c.id)) : []);
/** The chords to play today, in the map's order. None: the mix. */
export const pickedChords = (): readonly TreeChord[] => pickedToday;
export const othersAdded = (): boolean => pickedToday.length > 0 && picks.others;

function setPicks(ids: string[], others: boolean) {
  now = Date.now();
  Object.assign(picks, { day: srsDay(now, tz), ids, others: others && ids.length > 0 });
  save(PICKS, $state.snapshot(picks));
}
/** Pick chords, those not picked yet, or drop them if they all are. */
export function togglePicks(chords: readonly TreeChord[]) {
  const rest = pickedToday.filter((c) => !chords.includes(c));
  const all = chords.every((c) => pickedToday.includes(c));
  setPicks([...(all ? [] : chords), ...rest].map((c) => c.id), othersAdded());
}
export const addOthers = (on: boolean) => setPicks(pickedToday.map((c) => c.id), on);

let today = $derived(chordDeck(tries, toAsk(), now, tz));
/** The shapes that aren't skipped, as they stand today. Out of a session only: this replays everything played. */
export const deckNow = (): ChordDeck => today;

/** The choices as they were when the session started, and its deck and queue. */
let config: ChordsConfig = chordSettings();
let deck = new ChordDeck([], tz);
let queue: ChordQueue | null = null;
let last: Voicing | null = null;
let events: RoundEvent[] = [];
let history: HistoryNote[] = [];
let kinds: HistoryNote[] = [];

export function setChords(patch: Partial<ChordsConfig>) {
  updateSynced({ chords: { ...chordSettings(), ...patch } });
}

const drillFor = (c: ChordsConfig): DrillConfig => ({ roots: c.by === 'note' ? askedRoots(c) : [...ROOTS], intervals: ['1'] });

function drawItem(): Omit<QueueItem, 'id'> | 'end' {
  const shape = queue?.next();
  if (!shape) return 'end';
  last = drawVoicing(shape, rootChoice(config), tuning, last);
  const item = { root: last.root, tones: ['1'], voicing: last, fresh: !deck.cards.has(shape.id) };
  // By note, nothing says where on the neck: 12 frets up is as good.
  const up = config.by === 'note' ? octaveUp(last, tuning) : null;
  return up ? { ...item, places: new Ways([last, up]) } : item;
}

export const session = new DrillSession(
  () =>
    new DrillEngine(drillFor(config), {
      source: audio.info?.kind ?? 'browser',
      mode: 'chord-shapes',
      instrument: INSTRUMENT,
      drawItem,
      queueLen: AHEAD,
      help: { wrong: SRS.failWrong, ms: SRS.showMs },
      segmentInfo: () => ({ by: config.by }),
      onAttempt: (a) => {
        queueAttempt(a);
        const t = chordTry(a);
        if (!t) return;
        // Before the engine asks for the next chord, which depends on it.
        deck.add(t);
        queue!.done();
        tries = [...tries, t];
      },
      onSegment: queueSegment,
    }),
  {
    accepts: (ev) => {
      if (chords.phase !== 'running') return false;
      const limit = roundMs(chords.limit);
      if (limit != null && session.engine.activeMs(ev.pluckMs) > limit) {
        endRound(false);
        return false;
      }
      return true;
    },
    wrongNote: (midi): string | undefined => {
      const { queue, picks } = session.engine;
      const { notes } = queue[0].voicing!;
      const waiting = notes.filter((n) => !picks.some(([string]) => string === n.string));
      return waiting.some((n) => n.midi !== midi && mod12(n.midi) === mod12(midi)) ? OCTAVE_LABEL.wrong : undefined;
    },
    onOutcome: (out, ev) => {
      const t = session.engine.activeMs(ev.pluckMs);
      if (out.kind === 'wrong') {
        misses.push(out.midi);
        events.push({ t, name: out.target.root, midi: out.midi, ok: false, outside: false });
        return;
      }
      if (out.kind === 'lead' || out.kind === 'ignored') return;
      const notes = out.kind === 'strum' ? out.notes : out.note ? [out.note] : [];
      for (const { midi, ms, interrupted, spelled } of notes) events.push({ t, name: spelled, midi, ok: true, ms, interrupted });
      if (out.kind === 'part') return;
      const a = out.attempt;
      const shape = chordShape(a.shape!)!;
      const entry = { done: true, interrupted: a.interrupted, misses: misses.map((midi) => ({ midi, outside: false })) };
      history.push({ ...entry, name: playing, ms: a.responseMs });
      kinds.push({ ...entry, name: treeChord(shape.id)?.label ?? shape.type, ms: a.responseMs / shape.notes.length });
      misses = [];
      chords.done++;
      nextUp();
      if (!session.engine.queue.length) endRound(false);
    },
  },
);

/** The current chord's name and wrong notes, for the history. */
let playing = '';
let misses: number[] = [];

function nextUp() {
  const v = session.engine.queue[0]?.voicing;
  playing = v ? chordName(v) : '';
}

/** Every try, oldest first: what the stats are worked out from. */
export const chordTries = (): readonly ChordTry[] => tries;

/** A session can start: the history is known, and there is a shape to ask. */
export const canStart = (): boolean =>
  chords.loaded && (pickedToday.length && !picks.others ? pickedToday.flatMap((c) => c.shapes.map((s) => s.shape)) : MIX_SHAPES).some((s) => !skipped.has(s.id));

/** Start a session, or resume one cut short by lost audio. */
export function startOrResume() {
  if (chords.phase === 'running') {
    if (session.view.paused) session.togglePause();
    return;
  }
  now = Date.now();
  if (!canStart()) return;
  config = $state.snapshot(chordSettings()) as ChordsConfig;
  chords.limit = roundLimit(config);
  deck = chordDeck(tries, toAsk(), now, tz);
  const picked = TREE.filter((c) => pickedToday.includes(c));
  queue = new ChordQueue(deck, picked.map((c) => c.shapes.map((s) => s.shape)), othersAdded());
  last = null;
  events = [];
  history = [];
  kinds = [];
  misses = [];
  session.engine.setConfig(drillFor(config), performance.now()); // fresh queue and segment
  session.resetSession();
  session.start();
  chords.phase = 'running';
  chords.done = 0;
  chords.msLeft = roundMs(chords.limit) ?? 0;
  chords.msPlayed = 0;
  nextUp();
}

/** End the session now (from the pause screen) and show its results. */
export function endSession() {
  endRound(true);
}

function endRound(early: boolean) {
  if (chords.phase !== 'running') return;
  session.suspend();
  now = Date.now();
  // No chord finished (so nothing saved): no results, back to the page as first opened.
  if (!chords.done) return toIdle();
  const limit = roundMs(chords.limit);
  const played = session.engine.activeMs(performance.now());
  if (misses.length) history.push({ name: playing, done: false, misses: misses.map((midi) => ({ midi, outside: false })) });
  chords.phase = 'done';
  chords.msLeft = 0;
  chords.msPlayed = limit == null ? played : Math.min(played, limit);
  chords.summary = {
    ...summarizeRound(events, chords.msPlayed),
    history,
    kinds,
    limit: chords.limit,
    early: early || isOpenEnded(chords.limit),
    activeMs: chords.msPlayed,
    config,
  };
}

function toIdle() {
  chords.phase = 'idle';
  chords.summary = null;
  chords.msLeft = 0;
  chords.msPlayed = 0;
  session.resetSession();
}

setInterval(() => {
  if (chords.phase !== 'running' || !session.hasEngine) return;
  const used = session.engine.activeMs(performance.now());
  chords.msPlayed = used;
  const limit = roundMs(chords.limit);
  if (limit == null) return;
  chords.msLeft = Math.max(0, limit - used);
  if (used >= limit + GRACE_MS) endRound(false);
}, 100);

// The page may stay open overnight.
setInterval(() => {
  if (chords.phase !== 'running') now = Date.now();
}, 60_000);

/** The account whose history `tries` holds (undefined: not loaded). */
let loadedFor: string | undefined;

/** Load every chord played: from the server for an account, from this tab for a guest. */
export async function loadHistory() {
  const who = account.user;
  const key = who ?? '';
  if (loadedFor === key) return;
  loadedFor = key;
  chords.loadError = '';
  try {
    const got = (await loadAnswers('chord-shapes', INSTRUMENT)).flatMap((a) => chordTry(a) ?? []);
    if (account.user !== who) return;
    now = Date.now();
    tries = got;
    chords.loaded = true;
  } catch (e) {
    if (account.user === who) {
      loadedFor = undefined;
      chords.loadError = ai(`Couldn't load your chord history: ${(e as Error).message}`);
    }
  }
}

/** Signed in or out: the progress and sessions belong to the new account (or to no one). */
export function chordsAccountChanged() {
  if (session.hasEngine) {
    session.suspend();
    session.engine.newSegment();
    toIdle();
  }
  tries = [];
  chords.loaded = false;
  loadedFor = undefined; // the drill's page loads the new account's
}

/** The instrument changed: only guitar has the page, so its session ends. */
export function chordsInstrumentChanged() {
  if (session.hasEngine) session.suspend();
}
