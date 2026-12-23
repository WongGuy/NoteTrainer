// The Intervals drill: a root on the neck to play first, a string, and the interval
// to play on it. Which interval comes next is drawn from a bag weighted toward the slow and
// missed ones, like the Fretboard drill's; where it is asked is drawn at random
// from the shapes that fit (shared/intervals.ts).

import { ai } from '../../../shared/ai';
import { DrillEngine, arrangeNoRepeats, type QueueItem } from './drill';
import { DrillSession } from './session.svelte';
import { audio } from './audio/engine.svelte';
import { account } from './account.svelte';
import { api } from './api';
import { GRACE_MS, noteGoal, roundMs } from './fretboard.svelte';
import { instrument, intervalSettings, updateInstrument } from './settings.svelte';
import { flush, guestAttempts, queueAttempt, queueSegment } from './sync';
import { INSTRUMENTS, type InstrumentId } from '../../../shared/instruments';
import { summarizeRound, type RoundEvent, type RoundSummary } from '../../../shared/fretboard';
import {
  drawPrompt,
  intervalCounts,
  intervalGroup,
  latestPerInterval,
  statsByInterval,
  type IntervalTry,
  type Prompt,
  type RootChoice,
} from '../../../shared/intervals';
import { ROOTS, mod12, pitchClass } from '../../../shared/theory';
import { askedFrets, askedRoots, isOpenEnded, roundLimit, type AttemptRecord, type DrillConfig, type IntervalsConfig, type IntervalsHistory, type RoundLimit } from '../../../shared/types';

export type IntervalsResult = RoundSummary & {
  limit: RoundLimit;
  /** Ended from the pause screen. */
  early: boolean;
  /** Time spent playing (pauses left out). */
  activeMs: number;
  /** What the round was played with. */
  config: IntervalsConfig;
};

export const drill = $state({
  phase: 'idle' as 'idle' | 'running' | 'done',
  /** The current (or last) round's limit, fixed when it starts. */
  limit: { goal: 'time', length: 1 } as RoundLimit,
  /** Right notes so far in the round. */
  right: 0,
  /** Time left in a timed round. */
  msLeft: 60_000,
  /** Time played so far. */
  msPlayed: 0,
  summary: null as IntervalsResult | null,
  loadError: '',
});

/** Each interval's newest tries on `drillInstrument`, fret and note prompts alike. */
let tries: IntervalTry[] = [];
let drillInstrument: InstrumentId = instrument();
/** The choices as they were when the round started. */
let config: IntervalsConfig = intervalSettings();
let events: RoundEvent[] = [];
let bag: string[] = [];
let last: Prompt | null = null;

export function setIntervals(patch: Partial<IntervalsConfig>) {
  updateInstrument({ intervals: { ...intervalSettings(), ...patch } });
}

const rootChoice = (c: IntervalsConfig): RootChoice =>
  c.by === 'note' ? { by: 'note', roots: askedRoots(c) } : { by: 'fret', frets: askedFrets(c) };

const drillFor = (c: IntervalsConfig): DrillConfig => ({ roots: c.by === 'note' ? askedRoots(c) : [...ROOTS], intervals: c.intervals });

/** The next prompt: an interval from the bag (a new one drawn from the stats as they stand when it runs out), and a place for it. */
function drawItem(): Omit<QueueItem, 'id'> {
  if (!bag.length) {
    const group = last && intervalGroup(last.interval);
    const counts = intervalCounts(config.intervals, statsByInterval(tries), group);
    bag = arrangeNoRepeats([...counts].flatMap(([name, n]) => Array<string>(n).fill(name)), intervalGroup, group, Math.random);
  }
  last = drawPrompt(bag.shift()!, rootChoice(config), INSTRUMENTS[drillInstrument].tuning, last);
  return { root: last.root, tones: [last.interval], at: { from: last.from, answer: last.answer } };
}

const toTry = (a: AttemptRecord): IntervalTry => ({
  interval: a.interval,
  at: a.at,
  ms: a.responseMs,
  interrupted: a.interrupted,
  wrong: a.wrong.length,
});

export const session = new DrillSession(
  () =>
    new DrillEngine(drillFor(config), {
      source: audio.info?.kind ?? 'browser',
      mode: 'intervals',
      instrument: drillInstrument,
      drawItem,
      lead: ({ at }) => at?.from.midi,
      // The very pitch asked for. The same pitch on another string can't be told apart.
      judge: (midi, { at }) =>
        at && midi === at.answer.midi
          ? { string: at.answer.string, fret: at.answer.fret, rootString: at.from.string, rootFret: at.from.fret }
          : null,
      segmentInfo: () => ({ by: config.by }),
      onAttempt: (a) => {
        queueAttempt(a);
        if (a.mode === 'intervals') tries = latestPerInterval([...tries, toTry(a)]); // not from Learn
      },
      onSegment: queueSegment,
    }),
  {
    accepts: (ev) => {
      if (drill.phase !== 'running') return false;
      const limit = roundMs(drill.limit);
      if (limit != null && session.engine.activeMs(ev.pluckMs) > limit) {
        endRound(false);
        return false;
      }
      return true;
    },
    wrongNote: (midi, { root, pc }, lead) => (mod12(midi) === (lead ? pitchClass(root) : pc) ? ai('wrong octave') : undefined),
    onOutcome: (out, ev) => {
      const t = session.engine.activeMs(ev.pluckMs);
      if (out.kind === 'correct') {
        const a = out.attempt;
        events.push({ t, name: a.interval, midi: a.midi ?? 0, ok: true, ms: a.responseMs, interrupted: a.interrupted });
        drill.right++;
        const goal = noteGoal(drill.limit);
        if (goal != null && drill.right >= goal) endRound(false);
      } else if (out.kind === 'wrong') {
        events.push({ t, name: out.target.interval, midi: out.midi, ok: false, outside: mod12(out.midi) === out.target.pc });
      }
    },
  },
);

/** Start a round, or resume one cut short by lost audio. */
export function startOrResume() {
  if (drill.phase === 'running') {
    if (session.view.paused) session.togglePause();
    return;
  }
  if (drillInstrument !== instrument()) return;
  config = $state.snapshot(intervalSettings()) as IntervalsConfig;
  bag = [];
  events = [];
  drill.limit = roundLimit(config);
  drill.right = 0;
  session.engine.setInstrument(drillInstrument);
  session.engine.setMode(drill.limit.goal === 'learn' ? 'intervals-learn' : 'intervals');
  session.engine.setConfig(drillFor(config), performance.now()); // fresh queue and segment
  session.resetSession();
  session.start();
  drill.phase = 'running';
  drill.msLeft = roundMs(drill.limit) ?? 0;
  drill.msPlayed = 0;
}

/** End the round now (from the pause screen) and show its results. */
export function endSession() {
  endRound(true);
}

function endRound(early: boolean) {
  if (drill.phase !== 'running') return;
  session.suspend();
  // No right notes (so nothing saved): no results, back to the page as first opened.
  if (drill.right === 0) return toIdle();
  const limit = roundMs(drill.limit);
  const played = session.engine.activeMs(performance.now());
  drill.phase = 'done';
  drill.msLeft = 0;
  drill.msPlayed = limit == null ? played : Math.min(played, limit);
  drill.summary = {
    ...summarizeRound(events, drill.msPlayed),
    limit: drill.limit,
    early: early || isOpenEnded(drill.limit),
    activeMs: drill.msPlayed,
    config,
  };
}

function toIdle() {
  drill.phase = 'idle';
  drill.summary = null;
  drill.msLeft = 0;
  drill.msPlayed = 0;
  session.resetSession();
}

setInterval(() => {
  if (drill.phase !== 'running' || !session.hasEngine) return;
  const used = session.engine.activeMs(performance.now());
  drill.msPlayed = used;
  const limit = roundMs(drill.limit);
  if (limit == null) return;
  drill.msLeft = Math.max(0, limit - used);
  if (used >= limit + GRACE_MS) endRound(false);
}, 100);

/** The account and instrument whose history `tries` holds (undefined: not loaded). */
let loadedFor: string | undefined;

/** Load the current instrument's tries: from the server for an account, from this tab for a guest. */
export async function loadHistory() {
  const who = account.user;
  const inst = instrument();
  const key = `${who ?? ''}|${inst}`;
  if (loadedFor === key) return;
  if (inst !== drillInstrument) {
    clear();
    drillInstrument = inst;
  }
  loadedFor = key;
  drill.loadError = '';
  if (!who) {
    tries = latestPerInterval(
      guestAttempts()
        .filter((a) => a.mode === 'intervals' && (a.instrument ?? 'guitar') === inst)
        .map(toTry),
    );
    return;
  }
  try {
    await flush(); // include answers still waiting to be sent
    const res = await api<IntervalsHistory>('GET', `/api/intervals?instrument=${inst}`);
    if (account.user !== who || instrument() !== inst) return;
    // Keep answers made while the request was out.
    const seen = new Set(res.tries.map((t) => t.at));
    tries = latestPerInterval([...res.tries, ...tries.filter((t) => !seen.has(t.at))]);
  } catch (e) {
    if (account.user === who && instrument() === inst) {
      loadedFor = undefined;
      drill.loadError = ai(`Couldn't load your intervals history: ${(e as Error).message}`);
    }
  }
}

function clear() {
  if (session.hasEngine) {
    session.suspend();
    session.engine.newSegment();
    toIdle();
  }
  tries = [];
  last = null;
}

/** Signed in or out: the stats and rounds belong to the new account (or to no one). */
export function intervalsAccountChanged() {
  clear();
  loadedFor = undefined;
  void loadHistory();
}

/** The instrument changed: its own stats and rounds. */
export function intervalsInstrumentChanged() {
  if (instrument() !== drillInstrument) void loadHistory();
}
