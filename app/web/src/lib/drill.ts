// The practice engine: target queue, answer matching, timing, pausing.
// Pure logic (no DOM, no audio), so it is unit-tested directly.
//
// Times are in milliseconds on the page's performance.now() clock. A note's
// `pluckMs` is when the string was picked (mapped from the audio clock), not when
// detection finished, so detection and driver delay never inflate response times.

import { INTERVAL_NAMES, drillRoot, mod12, pitchClass, spellInterval, targetPc } from '../../../shared/theory';
import type { Cell } from '../../../shared/fretboard';
import { chordText } from '../../../shared/chart';
import { chordName, type Voicing } from '../../../shared/chordShapes';
import { nearest, type Ways } from '../../../shared/chordWays';
import type { InstrumentId } from '../../../shared/instruments';
import {
  DEFAULT_SYNCED,
  autoPauseMs,
  type AttemptRecord,
  type AudioSourceKind,
  type DrillConfig,
  type DrillMode,
  type SegmentRecord,
} from '../../../shared/types';

/** Notes queued ahead: the current one, five more on screen, and one sliding in. */
export const QUEUE_LEN = 7;
export const DEFAULT_AUTO_PAUSE_MS = autoPauseMs(DEFAULT_SYNCED)!;
/** Notes starting this soon after a resume belong to the pick that resumed. */
export const RESUME_PICK_MS = 50;
/**
 * While a chord rings, a note is now and then heard well below every string that
 * was picked. More semitones under the chord's lowest note than this, it isn't
 * counted against the player.
 */
const PHANTOM_BELOW = 2;
/**
 * A chord can be done with fewer notes than the player means to play of it: a shell
 * inside a larger shape. Notes that go on with it this soon after are still of that one.
 */
const REST_MS = 1500;

export type Rng = () => number;

export interface QueueItem {
  /** Position in the stream of notes asked: one more than the item before it. */
  id: number;
  root: string;
  tones: string[];
  /** Intervals drill: the root's square and the one to play. */
  at?: { from: Cell; answer: Cell };
  /** Fretboard drill, All box: the square to play. */
  square?: Cell;
  /** Chart drill: the rest of the chord's name, and where it is written. */
  chord?: { quality: string; bass?: string; bar: number; index: number };
  /** Chords drill: the notes to play, in any order. They are one answer. */
  voicing?: Voicing;
  /** Chart drill, chords: every way to play it, any of which will do. `voicing` is then the likeliest so far, once it is the chord to play. */
  ways?: Ways;
  /** Chords drill: the same shape in two places, lower first, either of which will do. `voicing` is then the one being played. */
  places?: Ways;
  /** Chords drill: a shape never played before. */
  fresh?: boolean;
}

/** A chord as it is asked: as the chart writes it, or by its shape. */
export const itemName = ({ root, chord, voicing }: QueueItem): string => (chord ? chordText({ root, ...chord }) : voicing ? chordName(voicing) : root);

export interface Target {
  root: string;
  interval: string;
  pc: number;
  spelled: string;
  at?: QueueItem['at'];
  square?: Cell;
}

/** A right note of a chord: which it was, and the time since the one before (or since the chord came up). */
export interface ChordNote {
  spelled: string;
  midi: number;
  ms: number;
  interrupted: boolean;
}

export type NoteOutcome =
  | { kind: 'correct'; spelled: string; attempt: AttemptRecord; note?: ChordNote }
  /** A chord strummed: the notes it still needed, all at once. */
  | { kind: 'strum'; voicing: Voicing; attempt: AttemptRecord; notes: ChordNote[] }
  /** One of a chord's notes, with more to come. */
  | { kind: 'part'; note: ChordNote }
  | { kind: 'wrong'; midi: number; target: Target }
  /** A note picked while the lead note was due: the lead itself (`ok`) or another. Not counted either way. */
  | { kind: 'lead'; ok: boolean; midi: number; target: Target }
  | { kind: 'ignored' };

/** Enabled intervals in the fixed order they are asked. */
export function orderedIntervals(selected: string[]): string[] {
  return INTERVAL_NAMES.filter((n) => selected.includes(n));
}

export function shuffle<T>(a: T[], rng: Rng) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
}

/**
 * The fewest back-to-back repeats any order of these copies can have, when the
 * key just before them is `prev` (null: none). Zero means a repeat-free order
 * exists. A key with n of the M copies needs n - 1 others between its copies,
 * one more if it may not come first: so 2n - M - 1 (or 2n - M) repeats it can't avoid.
 */
export function minRepeats<K>(counts: ReadonlyMap<K, number>, prev: K | null): number {
  let total = 0;
  for (const n of counts.values()) total += n;
  let worst = 0;
  for (const [k, n] of counts) if (n > 0) worst = Math.max(worst, 2 * n - total - (k === prev ? 0 : 1));
  return worst;
}

/**
 * Put every item in an order where no two neighbors share a key (a pitch class,
 * so enharmonic spellings count as the same note), and the first differs from
 * `prev`. The whole order is planned at once: each pick is made only among the
 * keys that still leave a repeat-free finish possible, so the order can never
 * paint itself into a corner. When no repeat-free order exists (one note holds
 * more than half the bag), it gives one with the fewest repeats possible.
 *
 * `family` groups keys (an interval's shapes): among the orders that do as well
 * by key, neighbors of one family are avoided too, as far as they can be.
 */
export function arrangeNoRepeats<T, K>(
  items: readonly T[],
  key: (item: T) => K,
  prev: K | null,
  rng: Rng,
  family?: (key: K) => number,
): T[] {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const k = key(item);
    let g = groups.get(k);
    if (!g) groups.set(k, (g = []));
    g.push(item);
  }
  for (const g of groups.values()) shuffle(g, rng);
  const counts = new Map([...groups].map(([k, g]) => [k, g.length]));
  const families = new Map<number, number>();
  if (family) for (const [k, n] of counts) families.set(family(k), (families.get(family(k)) ?? 0) + n);
  /** The family repeats still to come if `k` is next. */
  const familyCost = (k: K): number => {
    if (!family) return 0;
    const f = family(k);
    families.set(f, families.get(f)! - 1);
    const cost = (last !== null && family(last) === f ? 1 : 0) + minRepeats(families, f);
    families.set(f, families.get(f)! + 1);
    return cost;
  };

  const out: T[] = [];
  let last = prev;
  while (out.length < items.length) {
    const best = minRepeats(counts, last);
    // Keys that can come next without making the rest worse than the best still possible.
    let options: K[] = [];
    for (const [k, n] of counts) {
      if (n === 0) continue;
      counts.set(k, n - 1);
      const cost = (k === last ? 1 : 0) + minRepeats(counts, k);
      counts.set(k, n);
      if (cost === best) options.push(k);
    }
    if (family) {
      const costs = options.map(familyCost);
      const least = Math.min(...costs);
      options = options.filter((_, i) => costs[i] === least);
    }
    const weight = options.reduce((s, k) => s + counts.get(k)!, 0);
    // Weighted by copies left, as a plain shuffle would be.
    let r = rng() * weight;
    let pick = options[options.length - 1];
    for (const k of options) {
      r -= counts.get(k)!;
      if (r < 0) {
        pick = k;
        break;
      }
    }
    counts.set(pick, counts.get(pick)! - 1);
    if (family) families.set(family(pick), families.get(family(pick))! - 1);
    out.push(groups.get(pick)!.pop()!);
    last = pick;
  }
  return out;
}

/**
 * "Tetris bag": every enabled root twice, ordered so the same pitch (enharmonics
 * included) never comes twice in a row, across bags too, whenever that is possible.
 */
export function makeBag(roots: string[], lastPc: number | null, rng: Rng): string[] {
  return arrangeNoRepeats([...roots, ...roots], pitchClass, lastPc, rng);
}

export interface SessionCounters {
  correct: number;
  wrong: number;
}

/** Builds the next bag of roots to ask, in order. */
export type BagMaker = (roots: string[], lastPc: number | null, rng: Rng) => string[];

/**
 * Decides whether a played note answers the target: extra fields for its record
 * when it does, null when it is wrong.
 */
export type Judge = (midi: number, target: Target) => Partial<AttemptRecord> | null;

/** The right pitch class in any octave. */
export const anyOctave: Judge = (midi, target) => (mod12(midi) === target.pc ? {} : null);

export interface EngineOptions {
  source: AudioSourceKind;
  /** Which drill this is, stamped on its records. */
  mode: DrillMode;
  /** The instrument played, stamped on its records. Default: guitar. */
  instrument?: InstrumentId;
  /** Default: every root twice, never the same pitch twice in a row (makeBag). */
  makeBag?: BagMaker;
  /** Draws each item itself, instead of a root from the bag with every chosen tone (null: from the bag after all; 'end': there are no more). */
  drawItem?: () => Omit<QueueItem, 'id'> | null | 'end';
  /** Items queued, the current one included. Default: QUEUE_LEN. */
  queueLen?: number;
  /** Chords drill: this many wrong notes, or this long without a right one, shows the chord. */
  help?: { wrong: number; ms: number };
  /** Default: any octave of the right pitch class. */
  judge?: Judge;
  /** The MIDI note to play before each answer (the intervals drill's root). Default: none. */
  lead?: (target: Target) => number | undefined;
  /** Extra fields for each new segment (the fretboard's box). */
  segmentInfo?: () => Partial<SegmentRecord>;
  rng?: Rng;
  /** Convert a performance.now() time to wall-clock epoch ms. */
  toWall?: (perfMs: number) => number;
  newId?: () => string;
  onAttempt?: (a: AttemptRecord) => void;
  onSegment?: (s: SegmentRecord) => void;
}

export class DrillEngine {
  queue: QueueItem[] = [];
  toneIdx = 0;
  /** The current target's lead note has been played, so its answer is due. */
  leadPlayed = false;
  /** The current chord's notes so far, in the order played: the string, and ms since the chord came up. With many ways to play it, the strings of the likeliest. */
  picks: [string: number, ms: number][] = [];
  /** The current chord had to be shown. */
  shown = false;
  paused = true;
  /** Paused by the no-notes timeout rather than by the user. */
  autoPausedNow = false;
  /** Pause after this long without a pick; null turns auto-pause off. */
  autoPauseMs: number | null = DEFAULT_AUTO_PAUSE_MS;
  session: SessionCounters = { correct: 0, wrong: 0 };

  private config!: DrillConfig;
  private segment!: SegmentRecord;
  private segmentSent = false;
  private bag: string[] = [];
  private nextId = 0;
  private lastPc: number | null = null;
  private becameCurrentMs = 0;
  private lastActivityMs = 0;
  private ignoreBeforeMs = -Infinity;
  private interrupted = false;
  private autoPaused = false;
  private wrong: number[] = [];
  /** A chord with many ways: its right notes so far (MIDI, and ms since it came up), and the notes since the last of them that fit no way with the others, or are of them again. */
  private heard: [midi: number, ms: number][] = [];
  private astray: [midi: number, ms: number][] = [];
  /** A chord in two places: the notes only the other one has, since the last that only this one has. */
  private elsewhere: [midi: number, ms: number][] = [];
  /** Notes that went on with the chord before. They may have been this one's after all. */
  private loose: number[] = [];
  /** The chord before, while more of it may come. */
  private rest: { ways: Ways; midis: number[]; until: number } | null = null;
  /** The last chord played, which the next is suggested near to. */
  lastWay: Voicing | null = null;
  /** When the wait for a chord's next note began, the unpaused wait before that, and whether a pause cut into it. */
  private waitSince = 0;
  private waited = 0;
  private waitCut = false;
  /** Unpaused time before `activeSince`, and when the current unpaused stretch began. */
  private activeSum = 0;
  private activeSince = 0;
  private rng: Rng;
  private toWall: (perfMs: number) => number;
  private newId: () => string;

  constructor(config: DrillConfig, private opts: EngineOptions) {
    this.rng = opts.rng ?? Math.random;
    this.toWall = opts.toWall ?? ((ms) => performance.timeOrigin + ms);
    this.newId = opts.newId ?? (() => crypto.randomUUID());
    this.setConfig(config, 0);
  }

  get current(): Target {
    const item = this.queue[0];
    const interval = item.tones[this.toneIdx];
    return { root: item.root, interval, pc: targetPc(item.root, interval), spelled: spellInterval(item.root, interval), at: item.at, square: item.square };
  }

  /** The current target has been answered wrong at least once. */
  get missed(): boolean {
    return this.wrong.length > 0;
  }

  get mode(): DrillMode {
    return this.opts.mode;
  }

  get drill(): DrillConfig {
    return this.config;
  }

  get instrument(): InstrumentId {
    return this.opts.instrument ?? 'guitar';
  }

  /** Switch instrument. Starts a new segment; call setConfig next for its drill. */
  setInstrument(instrument: InstrumentId) {
    if (instrument !== this.instrument) {
      this.opts.instrument = instrument;
      this.newSegment();
    }
  }

  /** Switch the drill its records are stamped with. Starts a new segment. */
  setMode(mode: DrillMode) {
    if (mode !== this.mode) {
      this.opts.mode = mode;
      this.newSegment();
    }
  }

  setSource(source: AudioSourceKind) {
    if (source !== this.opts.source) {
      this.opts.source = source;
      this.newSegment();
    }
  }

  /** Change what is drilled. Starts a new segment and a fresh queue. */
  setConfig(config: DrillConfig, nowMs: number) {
    const roots = config.roots.length ? config.roots : ['C'];
    const intervals = orderedIntervals(config.intervals.length ? config.intervals : ['1']);
    this.config = { roots: [...roots], intervals, order: config.order ?? 'ascending' };
    this.bag = [];
    this.queue = [];
    this.fillQueue();
    this.toneIdx = 0;
    this.lastWay = null;
    this.rest = null;
    this.newSegment();
    this.resetAttempt(nowMs);
  }

  /** Start a new segment (e.g. when the account changes, so records stay together). */
  newSegment() {
    this.segment = {
      id: this.newId(),
      startedAt: this.toWall(0),
      drill: this.config,
      source: this.opts.source,
      mode: this.opts.mode,
      instrument: this.instrument,
      ...this.opts.segmentInfo?.(),
    };
    this.segmentSent = false;
  }

  private fillQueue() {
    while (this.queue.length < (this.opts.queueLen ?? QUEUE_LEN)) {
      const item = this.nextItem();
      if (!item) break;
      this.queue.push(item);
    }
  }

  private nextItem(): QueueItem | null {
    const drawn = this.opts.drawItem?.();
    if (drawn === 'end') return null;
    if (drawn) return { id: this.nextId++, ...drawn };
    if (this.bag.length === 0) this.bag = (this.opts.makeBag ?? makeBag)(this.config.roots, this.lastPc, this.rng);
    const root = this.bag.shift()!;
    this.lastPc = pitchClass(root);
    const tones = [...this.config.intervals];
    if (this.config.order === 'descending') tones.reverse();
    else if (this.config.order === 'random') shuffle(tones, this.rng);
    return { id: this.nextId++, root, tones };
  }

  private resetAttempt(nowMs: number) {
    this.becameCurrentMs = nowMs;
    this.lastActivityMs = Math.max(this.lastActivityMs, nowMs);
    this.interrupted = this.paused;
    this.autoPaused = false;
    this.wrong = [];
    this.leadPlayed = false;
    this.picks = [];
    this.shown = false;
    this.heard = [];
    this.astray = [];
    this.elsewhere = [];
    this.loose = [];
    this.guess();
    this.waitFrom(nowMs, this.interrupted);
  }

  /** The way the current chord is likeliest being played, of `from` (or of all with its notes so far), and its notes so far on that one's strings. */
  private guess(from?: Voicing[]) {
    const item = this.queue[0];
    if (!item?.ways) return;
    const v = (item.voicing = nearest(from ?? item.ways.with(this.heard.map(([m]) => m)), this.lastWay));
    const on = (midi: number) => v.notes.find((n) => n.midi === midi);
    this.picks = [...this.loose.map((m): [number, number] => [m, 0]), ...this.heard].flatMap(([m, ms]) => (on(m) ? [[on(m)!.string, ms] as [number, number]] : []));
  }

  private waitFrom(ms: number, cut = false) {
    this.waitSince = ms;
    this.waited = 0;
    this.waitCut = cut;
  }

  start(nowMs: number) {
    this.paused = false;
    this.autoPausedNow = false;
    this.segment.startedAt = this.toWall(nowMs);
    this.resetAttempt(nowMs);
    this.lastActivityMs = nowMs;
    this.activeSum = 0;
    this.activeSince = nowMs;
  }

  /** Time spent unpaused since start(), ms: the clock a timed round runs on. */
  activeMs(nowMs: number): number {
    return this.activeSum + (this.paused ? 0 : Math.max(0, nowMs - this.activeSince));
  }

  pause(nowMs: number, auto = false) {
    if (this.paused) return;
    this.activeSum += Math.max(0, nowMs - this.activeSince);
    this.paused = true;
    this.autoPausedNow = auto;
    this.interrupted = true;
    this.waitCut = true;
    this.waited += Math.max(0, nowMs - this.waitSince);
    if (auto) this.autoPaused = true;
    this.lastActivityMs = nowMs;
  }

  /**
   * Resume; the current target's clock restarts now. Notes picked before this
   * (e.g. the arpeggio that resumed, see DrillStage.svelte) are not answers.
   */
  resume(nowMs: number) {
    if (!this.paused) return;
    this.ignoreBeforeMs = nowMs + RESUME_PICK_MS;
    this.paused = false;
    this.autoPausedNow = false;
    this.becameCurrentMs = nowMs;
    this.lastActivityMs = nowMs;
    this.activeSince = nowMs;
    this.waitSince = nowMs;
  }

  toggle(nowMs: number) {
    if (this.paused) this.resume(nowMs);
    else this.pause(nowMs);
  }

  /** Call regularly (e.g. every animation frame) to apply the auto-pause, and to show a chord the player is stuck on. */
  tick(nowMs: number) {
    if (this.paused) return;
    if (this.opts.help && this.queue[0]?.voicing && this.waited + nowMs - this.waitSince >= this.opts.help.ms) this.shown = true;
    if (this.autoPauseMs == null) return;
    if (nowMs - this.lastActivityMs >= this.autoPauseMs) this.pause(nowMs, true);
  }

  /** A pick happened (pitched or not), which holds off the auto-pause. */
  onPick(nowMs: number) {
    if (!this.paused) this.lastActivityMs = Math.max(this.lastActivityMs, nowMs);
  }

  onNote(midi: number, pluckMs: number, nowMs: number): NoteOutcome {
    if (this.paused || pluckMs < this.ignoreBeforeMs) return { kind: 'ignored' };
    this.lastActivityMs = Math.max(this.lastActivityMs, nowMs);
    const target = this.current;
    const played = Math.round(midi);
    const { ways, places } = this.queue[0];
    if (ways) return this.onAnyWay(ways, target, played, pluckMs);
    if (places) this.follow(places, played, pluckMs);
    const { voicing } = this.queue[0];
    if (voicing) return this.onChordNote(voicing, target, played, pluckMs);
    const lead = this.leadPlayed ? undefined : this.opts.lead?.(target);
    if (lead !== undefined) {
      const ok = played === lead;
      if (ok) {
        // The answer is timed from here, whatever happened before.
        this.resetAttempt(pluckMs);
        this.leadPlayed = true;
      }
      return { kind: 'lead', ok, midi: played, target };
    }
    const extra = (this.opts.judge ?? anyOctave)(played, target);
    if (!extra) {
      this.wrong.push(played);
      this.session.wrong++;
      return { kind: 'wrong', midi: played, target };
    }

    this.session.correct++;
    return { kind: 'correct', spelled: target.spelled, attempt: this.answered(target, played, pluckMs, extra) };
  }

  /**
   * A chord in two places: go to the other one if that is where the player is. They are
   * when it has every note so far, or two that this one doesn't. The two never mix.
   */
  private follow({ list }: Ways, played: number, pluckMs: number) {
    const here = this.queue[0].voicing!;
    const there = list.find((v) => v !== here)!;
    const has = (v: Voicing, midi: number) => v.notes.some((n) => n.midi === midi);
    if (!has(there, played)) {
      if (has(here, played)) this.elsewhere = [];
      return;
    }
    if (has(here, played)) return;
    if (!this.elsewhere.some(([m]) => m === played)) this.elsewhere.push([played, Math.round(Math.max(0, pluckMs - this.becameCurrentMs))]);
    const all = this.picks.every(([string]) => has(there, here.notes.find((n) => n.string === string)!.midi));
    if (!all && this.elsewhere.length < 2) return;
    const before = this.elsewhere.filter(([m]) => m !== played);
    this.moveTo(there, before);
  }

  /** The chord is being played there: its notes so far that are in that one too, and `more`, on that one's strings. */
  private moveTo(there: Voicing, more: [midi: number, ms: number][] = []) {
    const here = this.queue[0].voicing!;
    if (here === there) return;
    const heard = this.picks.map(([string, ms]): [number, number] => [here.notes.find((n) => n.string === string)!.midi, ms]);
    this.queue[0].voicing = there;
    this.picks = [...heard, ...more].flatMap(([midi, ms]) => {
      const on = there.notes.find((n) => n.midi === midi);
      return on ? [[on.string, ms] as [number, number]] : [];
    });
    this.elsewhere = [];
  }

  /** A note played toward a chord: the very pitches, in any order. One played again goes by. */
  private onChordNote({ shape, notes, rootFret, root }: Voicing, target: Target, played: number, pluckMs: number): NoteOutcome {
    if (played < Math.min(...notes.map((n) => n.midi)) - PHANTOM_BELOW) return { kind: 'ignored' };
    const hit = notes.find((n) => n.midi === played && !this.picks.some(([string]) => string === n.string));
    if (!hit) return notes.some((n) => n.midi === played) ? { kind: 'ignored' } : this.wrongInChord(target, played);
    this.session.correct++;
    const spelled = spellInterval(root, hit.label);
    const note: ChordNote = { spelled, midi: played, ms: Math.max(0, pluckMs - this.waitSince), interrupted: this.waitCut };
    this.picks.push([hit.string, Math.round(Math.max(0, pluckMs - this.becameCurrentMs))]);
    this.waitFrom(pluckMs);
    if (this.picks.length < notes.length) return { kind: 'part', note };
    const square = { string: shape.rootString, fret: rootFret };
    return { kind: 'correct', spelled, note, attempt: this.answered(target, played, pluckMs, { ...square, shape: shape.id, shown: this.shown, picks: this.picks }) };
  }

  /**
   * A note played toward a chord that may be played in many ways: right while some way
   * has every note so far. Two in a row that don't fit those, but do fit each other, are
   * the player starting over with another shape. A note played again goes by, but may be
   * the first of those two.
   */
  private onAnyWay(ways: Ways, target: Target, played: number, pluckMs: number): NoteOutcome {
    const midis = this.heard.map(([m]) => m);
    const { rest } = this;
    if (rest && !this.heard.length && !this.wrong.length && pluckMs < rest.until && !rest.midis.includes(played) && rest.ways.with([...rest.midis, played]).length) {
      rest.midis.push(played);
      rest.until = pluckMs + REST_MS;
      this.loose.push(played);
      this.becameCurrentMs = pluckMs;
      this.waitFrom(pluckMs);
      return { kind: 'ignored' };
    }
    if (played < Math.min(...ways.with(midis).flatMap((v) => v.notes.map((n) => n.midi))) - PHANTOM_BELOW) return { kind: 'ignored' };
    const note: [number, number] = [played, Math.round(Math.max(0, pluckMs - this.becameCurrentMs))];
    const repeat = midis.includes(played);
    if (!repeat && ways.with([...midis, played]).length) this.heard.push(note);
    else {
      // The last note picked twice is no new start.
      if (repeat && (this.astray.length ? this.astray.some(([m]) => m === played) : played === midis.at(-1))) return { kind: 'ignored' };
      this.astray.push(note);
      const again = this.astray.map(([m]) => m);
      const over = again.length > 1 && new Set(again).size === again.length && !again.every((m) => midis.includes(m)) && ways.with(again).length > 0;
      if (!over) return repeat ? { kind: 'ignored' } : this.wrongInChord(target, played);
      this.heard = this.astray;
      this.loose = [];
    }
    this.astray = [];
    this.rest = null;
    const now = this.heard.map(([m]) => m);
    const left = ways.with(now);
    const whole = left.filter((v) => v.notes.every((n) => now.includes(n.midi) || this.loose.includes(n.midi)));
    this.guess(whole.length ? whole : left);
    const { voicing } = this.queue[0];
    const { label } = voicing!.notes.find((n) => n.midi === played)!;
    const spelled = spellInterval(target.root, label);
    const heard: ChordNote = { spelled, midi: played, ms: Math.max(0, pluckMs - this.waitSince), interrupted: this.waitCut };
    this.session.correct++;
    this.waitFrom(pluckMs);
    if (!whole.length) return { kind: 'part', note: heard };
    const attempt = this.anyWayDone(ways, voicing!, target, played, pluckMs, this.picks);
    return { kind: 'correct', spelled, note: heard, attempt };
  }

  private anyWayDone(ways: Ways, voicing: Voicing, target: Target, played: number, pluckMs: number, picks: [string: number, ms: number][]): AttemptRecord {
    this.lastWay = voicing;
    const { shape, rootFret, root, notes } = voicing;
    // A chart can name roots the drills don't (Cb): saved under the one they do.
    const saved = { root: drillRoot(root), string: shape.rootString, fret: rootFret, shape: shape.id, shown: this.shown, picks };
    const attempt = this.answered(target, played, pluckMs, saved);
    this.rest = { ways, midis: notes.map((n) => n.midi), until: pluckMs + REST_MS };
    return attempt;
  }

  private wrongInChord(target: Target, played: number): NoteOutcome {
    this.wrong.push(played);
    this.session.wrong++;
    if (this.opts.help && this.wrong.length >= this.opts.help.wrong) this.shown = true;
    return { kind: 'wrong', midi: played, target };
  }

  /** The chord was strummed: right, or with `wrong` (a MIDI note) in it. `played`: where any way to play it will do, the notes of the one that was. */
  onStrum(wrong: number | null, pluckMs: number, nowMs: number, played?: readonly number[]): NoteOutcome {
    const { ways, places } = this.queue[0];
    if (places && wrong === null && !this.paused && pluckMs >= this.ignoreBeforeMs) {
      const [there] = played ? places.exactly(played) : [];
      if (!there) return { kind: 'ignored' };
      this.moveTo(there);
    }
    if (ways && !this.paused && pluckMs >= this.ignoreBeforeMs) {
      // The other strings of the chord before, or a chord that was already counted.
      if (wrong !== null && this.rest && !this.heard.length && pluckMs < this.rest.until - REST_MS / 2) return { kind: 'ignored' };
      if (wrong === null) {
        const same = played ? ways.exactly(played) : [];
        if (!same.length) return { kind: 'ignored' };
        this.heard = this.heard.filter(([m]) => played!.includes(m));
        this.loose = [];
        this.guess(same);
      }
    }
    const { voicing } = this.queue[0];
    if (this.paused || pluckMs < this.ignoreBeforeMs || !voicing) return { kind: 'ignored' };
    this.lastActivityMs = Math.max(this.lastActivityMs, nowMs);
    const target = this.current;
    if (wrong !== null) return this.wrongInChord(target, wrong);
    const { shape, rootFret, root } = voicing;
    const left = voicing.notes.filter((n) => !this.picks.some(([string]) => string === n.string));
    // They share the wait.
    const ms = Math.max(0, pluckMs - this.waitSince) / left.length;
    const notes = left.map((n): ChordNote => ({ spelled: spellInterval(root, n.label), midi: n.midi, ms, interrupted: this.waitCut }));
    this.session.correct += left.length;
    const at = Math.round(Math.max(0, pluckMs - this.becameCurrentMs));
    const picks = [...this.picks, ...left.map((n): [number, number] => [n.string, at])];
    const attempt = ways
      ? this.anyWayDone(ways, voicing, target, voicing.notes[0].midi, pluckMs, picks)
      : this.answered(target, left[0].midi, pluckMs, { string: shape.rootString, fret: rootFret, shape: shape.id, shown: this.shown, picks });
    return { kind: 'strum', voicing, attempt, notes };
  }

  /** The current target was answered: its record, and on to the next. */
  private answered(target: Target, played: number, pluckMs: number, extra: Partial<AttemptRecord>): AttemptRecord {
    const responseMs = Math.max(0, pluckMs - this.becameCurrentMs);
    const attempt: AttemptRecord = {
      id: this.newId(),
      segmentId: this.segment.id,
      at: Math.round(this.toWall(pluckMs)),
      root: target.root,
      interval: target.interval,
      targetPc: target.pc,
      responseMs: Math.round(responseMs),
      interrupted: this.interrupted,
      autoPaused: this.autoPaused,
      wrong: this.wrong,
      source: this.opts.source,
      mode: this.opts.mode,
      instrument: this.instrument,
      midi: played,
      ...extra,
    };
    if (!this.segmentSent) {
      this.segmentSent = true;
      this.opts.onSegment?.(this.segment);
    }
    this.opts.onAttempt?.(attempt);

    // Advance: next tone of this root, or the next root.
    this.toneIdx++;
    if (this.toneIdx >= this.queue[0].tones.length) {
      this.queue.shift();
      this.fillQueue();
      this.toneIdx = 0;
    }
    this.resetAttempt(pluckMs);
    this.interrupted = false;
    return attempt;
  }

  resetSession() {
    this.session = { correct: 0, wrong: 0 };
  }
}
