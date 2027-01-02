// The Chords drill: chord shapes, a few new ones a day, each coming back as it is
// about to be forgotten (shared/chordSrs.ts). A chord shows the intervals on its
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
import { chordSettings, updateSynced } from './settings.svelte';
import { OCTAVE_LABEL } from './labels';
import { queueAttempt, queueSegment } from './sync';
import { INSTRUMENTS } from '../../../shared/instruments';
import { chordName, chordShape, drawVoicing, octaveUp, type ChordShape, type Voicing } from '../../../shared/chordShapes';
import { TREE_SHAPES, treeChord, unpicked } from '../../../shared/chordTree';
import { ChordDeck, ChordQueue, SRS, chordDeck, chordTry, srsDay, type ChordTry } from '../../../shared/chordSrs';
import { summarizeRound, type HistoryNote, type RoundEvent, type RoundSummary } from '../../../shared/fretboard';
import { ROOTS, mod12 } from '../../../shared/theory';
import { askedRoots, isOpenEnded, rootChoice, roundLimit, type ChordsConfig, type DrillConfig, type RoundLimit } from '../../../shared/types';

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
  limit: { goal: 'review' } as RoundLimit,
  /** Chords finished, and those a review still has to ask. */
  done: 0,
  left: 0,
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
/** The time the page last looked at the clock: a new day brings new chords. */
let now = $state(Date.now());
setInterval(() => {
  const at = Date.now();
  if (srsDay(at, tz) !== srsDay(now, tz)) now = at;
}, 30_000);

/** Ids of the shapes being learned: those picked, or until any are, those played before, or what everyone starts with. */
let learning = $derived<ReadonlySet<string>>(new Set(chordSettings().learn ?? unpicked(new Set(tries.map((t) => t.shape)))));
export const isLearned = (id: string): boolean => learning.has(id);

/** Start or stop learning shapes. */
export function learn(ids: readonly string[], on: boolean) {
  // Until the history is in, what is being learned isn't known.
  if (!chords.loaded) return;
  const next = new Set(learning);
  for (const id of ids) {
    if (on) next.add(id);
    else next.delete(id);
  }
  setChords({ learn: TREE_SHAPES.filter((s) => next.has(s.id)).map((s) => s.id) });
}

const toLearn = (): ChordShape[] => TREE_SHAPES.filter((s) => learning.has(s.id));
let today = $derived(chordDeck(tries, toLearn(), now, tz));
/** The shapes as they stand today. Out of a session only: this replays everything played. */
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
  chords.left = queue!.left();
}

/** Every try, oldest first: what the stats are worked out from. */
export const chordTries = (): readonly ChordTry[] => tries;

/** Shapes a review would ask now: due (those being learned included), and new. */
export function dueToday(): { due: number; fresh: number } {
  const d = deckNow();
  const left = new ChordQueue(d, true).left();
  const fresh = d.newLeft();
  return { due: left - fresh, fresh };
}

/** A session can start: the history is known, and a review has something to ask. */
export const canStart = (): boolean => {
  if (!chords.loaded || !learning.size) return false;
  const { due, fresh } = dueToday();
  return roundLimit(chordSettings()).goal !== 'review' || due + fresh > 0;
};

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
  deck = chordDeck(tries, toLearn(), now, tz);
  queue = new ChordQueue(deck, chords.limit.goal === 'review');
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
