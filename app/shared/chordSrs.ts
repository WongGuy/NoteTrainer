// When each chord shape comes back: FSRS (github.com/open-spaced-repetition), as
// Anki has it, graded by how the shape was played instead of by the player.
//
// Nothing here is saved. A deck is worked out from the answers, oldest first, as
// every other stat is, so it is the same on every computer and the rules can change
// without losing anything learned.

import { fsrs, type FSRSState, type Grade } from 'ts-fsrs';
import { chordShape, packShapes, type ChordPack, type ChordShape } from './chordShapes';
import { STATS_WINDOW, type CellStats } from './fretboard';
import { median } from './stats';
import type { Answer } from './answers';

export const SRS = {
  /** A shape is due when the chance it is still known has fallen to this. Above Anki's 90%: speed goes before memory does. */
  retention: 0.95,
  /** Longest wait, in days. */
  maxDays: 30,
  /** Wrong notes that show the shape, and so fail it. */
  failWrong: 2,
  /** This long without a right note shows it too, ms. */
  showMs: 10_000,
  /** Times slower and faster than the player's pace that make a clean try Hard and Easy. */
  hardPace: 2,
  easyPace: 0.6,
  /** The pace: the median time per note over this many clean tries. */
  paceTries: 30,
  /** What it starts from, as heavily as this many tries, ms per note. */
  startPace: 1500,
  startTries: 10,
  /** Shapes being learned at once. */
  learning: 3,
  /** Chords later that a shape being learned comes back, the first time and the second. */
  steps: [3, 8],
  /** New shapes a day, to start with, at least and at most. */
  newStart: 3,
  newMin: 1,
  newMax: 6,
  /** The daily number goes up a day after this share of reviews held, and down after this. Over the last so many reviews, once there are a few. */
  upAt: 0.9,
  downAt: 0.8,
  reviews: 20,
  fewReviews: 5,
  /** The day starts at this hour, so playing past midnight is still today. */
  dayStartHour: 4,
} as const;

const AGAIN = 1, HARD = 2, GOOD = 3, EASY = 4; // ts-fsrs's Rating

const model = fsrs({ request_retention: SRS.retention, maximum_interval: SRS.maxDays, enable_fuzz: false });
const daysUntilDue = (s: FSRSState) => model.next_interval(s.stability, 0);

/** The day `at` is on for the schedule, as a day number. */
export const srsDay = (at: number, tzOffsetMin: number): number =>
  Math.floor((at - (tzOffsetMin + SRS.dayStartHour * 60) * 60_000) / 86_400_000);

/** One shape played through. */
export interface ChordTry {
  at: number;
  shape: string;
  /** From the chord before it to its last note, ms. */
  ms: number;
  /** Wrong notes: not in the chord, or (in answers from before 2027) played a second time. */
  wrong: number;
  /** The shape was shown before it was finished. */
  shown: boolean;
  /** Paused partway: its time says nothing. */
  interrupted: boolean;
  /** All its notes at once, which is always quicker than one by one. */
  strummed: boolean;
}

const atOnce = (picks: Answer['picks']) => !!picks && picks.every(([, ms]) => ms === picks[0][1]);

export function chordTry(a: Answer): ChordTry | null {
  if (a.mode !== 'chord-shapes' || !a.shape || !chordShape(a.shape)) return null;
  return { at: a.at, shape: a.shape, ms: a.responseMs, wrong: a.wrong.length, shown: a.shown ?? false, interrupted: a.interrupted, strummed: a.strummed ?? atOnce(a.picks) };
}

const perNote = (t: ChordTry) => t.ms / chordShape(t.shape)!.notes.length;
const played = (t: ChordTry) => (t.strummed ? 'strummed' : 'picked');

export interface ChordCard {
  shape: ChordShape;
  memory: FSRSState;
  /** Day last graded, and the day it is due. */
  day: number;
  due: number;
  /** Times still to come back today: it is being learned. */
  steps: number;
  /** Recalled on a day after the one it was met on, ever. */
  held: boolean;
  /** Failed when last reviewed. */
  lapsed: boolean;
}

/** One pack's shapes as they stand. */
export class ChordDeck {
  readonly cards = new Map<string, ChordCard>();
  /** Every shape in the pack, in the order they are learned. */
  readonly shapes: ChordShape[];
  /** The day it stands at, and new shapes met and times each was played on it. */
  day = -Infinity;
  met = 0;
  readonly plays = new Map<string, number>();
  /** New shapes a day, for now. */
  newPerDay: number = SRS.newStart;

  /** Times per note of the last clean tries: picked, and strummed. */
  private paces: Record<'picked' | 'strummed', number[]> = { picked: [], strummed: [] };
  /** Whether each of the last reviews held, and whether there were any today. */
  private reviews: boolean[] = [];
  private reviewed = false;

  constructor(
    pack: ChordPack,
    private tzOffsetMin: number,
  ) {
    this.shapes = packShapes(pack);
  }

  /** The player's time per note, ms: a strum is only compared with strums. */
  pace(how: 'picked' | 'strummed'): number {
    const paces = this.paces[how];
    return median([...paces, ...Array<number>(Math.max(0, SRS.startTries - paces.length)).fill(SRS.startPace)])!;
  }

  grade(t: ChordTry): Grade {
    if (t.shown || t.wrong >= SRS.failWrong) return AGAIN;
    if (t.wrong) return HARD;
    if (t.interrupted) return GOOD;
    const pace = perNote(t) / this.pace(played(t));
    return pace > SRS.hardPace ? HARD : pace < SRS.easyPace ? EASY : GOOD;
  }

  /** Bring it to the day `at` is on. */
  to(at: number) {
    const day = srsDay(at, this.tzOffsetMin);
    if (day <= this.day) return;
    this.day = day;
    this.met = 0;
    this.plays.clear();
    if (this.reviewed && this.reviews.length >= SRS.fewReviews) {
      const held = this.reviews.filter(Boolean).length / this.reviews.length;
      if (held >= SRS.upAt) this.newPerDay = Math.min(SRS.newMax, this.newPerDay + 1);
      else if (held < SRS.downAt) this.newPerDay = Math.max(SRS.newMin, this.newPerDay - 1);
    }
    this.reviewed = false;
  }

  /** The next try, in the order they were played. */
  add(t: ChordTry) {
    this.to(t.at);
    const grade = this.grade(t);
    const card = this.cards.get(t.shape);
    this.plays.set(t.shape, (this.plays.get(t.shape) ?? 0) + 1);
    if (!t.wrong && !t.shown && !t.interrupted) this.paces[played(t)] = [...this.paces[played(t)], perNote(t)].slice(-SRS.paceTries);

    if (!card) {
      this.met++;
      // How a new shape went the first time says how much more of it today needs.
      const steps = grade === AGAIN ? 2 : grade === HARD ? 1 : 0;
      const shape = chordShape(t.shape)!;
      this.put({ shape, memory: model.next_state(null, 0, grade), day: this.day, due: 0, steps, held: false, lapsed: false });
    } else if (this.day > card.day) {
      const held = grade > AGAIN;
      this.reviewed = true;
      this.reviews = [...this.reviews, held].slice(-SRS.reviews);
      const memory = model.next_state(card.memory, this.day - card.day, grade);
      this.put({ ...card, memory, day: this.day, steps: held ? 0 : 2, held: card.held || held, lapsed: !held });
    } else if (card.steps) {
      this.put({ ...card, memory: model.next_state(card.memory, 0, grade), steps: grade === AGAIN ? 2 : card.steps - 1 });
    }
    // Played again the same day for practice: kept, but nothing to learn from.
  }

  private put(card: ChordCard) {
    this.cards.set(card.shape.id, { ...card, due: card.day + daysUntilDue(card.memory) });
  }

  /** Shapes to review today, the one likeliest forgotten first. */
  dueNow(): ChordCard[] {
    const recall = (c: ChordCard) => model.forgetting_curve(this.day - c.day, c.memory.stability);
    return [...this.cards.values()].filter((c) => this.day > c.day && this.day >= c.due).sort((a, b) => recall(a) - recall(b));
  }

  /** Shapes failed or fumbled today and not yet back in hand. */
  learningNow(): ChordCard[] {
    return [...this.cards.values()].filter((c) => c.steps && c.day === this.day);
  }

  /**
   * New shapes that could be next, in order: another of a chord's shapes only once
   * one of every chord has been recalled on a later day, and so on for each after it.
   */
  open(): ChordShape[] {
    const out: ChordShape[] = [];
    let waiting = 0;
    for (const s of this.shapes) {
      if (s.tier > waiting && waiting) break;
      const card = this.cards.get(s.id);
      if (!card) out.push(s);
      if (!card?.held) waiting = s.tier;
    }
    return out;
  }

  /** How many of them today still has room for. */
  newLeft(): number {
    return Math.max(0, Math.min(this.newPerDay - this.met, this.open().length));
  }

  /** How far a shape has got. Known: recalled on a day after the one it was met on. */
  progress(id: string): 'new' | 'learning' | 'known' {
    const c = this.cards.get(id);
    return !c ? 'new' : c.held && !c.lapsed ? 'known' : 'learning';
  }
}

/** The decks of `packs`, as `tries` (oldest first, of any pack) left them. */
export function chordDecks<P extends ChordPack>(tries: readonly ChordTry[], packs: readonly P[], now: number, tzOffsetMin: number): Record<P, ChordDeck> {
  const decks = new Map<ChordShape['pack'], ChordDeck>(packs.map((p) => [p, new ChordDeck(p, tzOffsetMin)]));
  for (const t of tries) decks.get(chordShape(t.shape)!.pack)?.add(t);
  for (const d of decks.values()) d.to(now);
  return Object.fromEntries(decks) as Record<P, ChordDeck>;
}

/**
 * What a session asks next: shapes being learned as they come back, then what is
 * due, then new ones as the day has room. After that a review is over; any other
 * session goes on with what has been met, the weakest most often.
 */
export class ChordQueue {
  /** Asked for, and not yet played. */
  private queued: string[] = [];
  private asked = 0;
  private played = 0;
  private last: string | null = null;
  /** When a shape being learned comes back, as its place in the session. */
  private back = new Map<string, number>();

  constructor(
    private deck: ChordDeck,
    /** Stop when today's shapes are done. */
    private review: boolean,
  ) {}

  next(): ChordShape | null {
    const shape = this.pick();
    if (!shape) return null;
    this.queued.push(shape.id);
    this.last = shape.id;
    this.asked++;
    return shape;
  }

  /** The shape at the front was played, and the deck knows. */
  done() {
    const id = this.queued.shift()!;
    const steps = this.deck.cards.get(id)?.steps ?? 0;
    if (steps) this.back.set(id, this.played + SRS.steps[SRS.steps.length - steps]);
    else this.back.delete(id);
    this.played++;
  }

  /** Shapes a review still has to ask, those queued included. */
  left(): number {
    const { deck } = this;
    const again = deck.learningNow().reduce((n, c) => n + c.steps - (this.queued.includes(c.shape.id) ? 1 : 0), 0);
    const due = deck.dueNow().filter((c) => !this.queued.includes(c.shape.id)).length;
    return this.queued.length + again + due + Math.max(0, deck.newLeft() - this.queuedNew());
  }

  private queuedNew = () => this.queued.filter((id) => !this.deck.cards.has(id)).length;

  private pick(): ChordShape | null {
    const { deck } = this;
    const free = <T extends { shape: ChordShape }>(list: T[]) => list.filter((c) => !this.queued.includes(c.shape.id));
    // One left from an earlier session today is ready now.
    const place = (c: ChordCard) => this.back.get(c.shape.id) ?? 0;
    const learning = free(deck.learningNow()).sort((a, b) => place(a) - place(b));
    const ready = learning.find((c) => place(c) <= this.asked && c.shape.id !== this.last);
    if (ready) return ready.shape;

    const due = free(deck.dueNow());
    if (due.length) return due[0].shape;

    const fresh = this.queuedNew();
    if (deck.newLeft() > fresh && deck.learningNow().length + fresh < SRS.learning) {
      const next = deck.open().find((s) => !this.queued.includes(s.id));
      if (next) return next;
    }

    // Nothing else to put between a shape and its return: early is fine, straight after itself isn't.
    const early = learning.find((c) => c.shape.id !== this.last)?.shape;
    if (this.review && (early || !learning.length)) return early ?? null;
    return this.practice() ?? early ?? learning[0]?.shape ?? null;
  }

  /** A shape already met: the least stable come up to three times as often as the most. */
  private practice(): ChordShape | null {
    const { deck } = this;
    const all = [...deck.cards.values()].sort((a, b) => a.memory.stability - b.memory.stability);
    let best: ChordShape | null = null;
    let least = Infinity;
    all.forEach(({ shape, steps }, i) => {
      if (steps || shape.id === this.last) return;
      const need = 3 - (2 * i) / Math.max(1, all.length - 1);
      const had = ((deck.plays.get(shape.id) ?? 0) + this.queued.filter((id) => id === shape.id).length + 0.5) / need;
      if (had < least) [best, least] = [shape, had];
    });
    return best;
  }
}

export interface ShapeStats extends CellStats {
  /** Every try, not just those counted. */
  total: number;
}

/** Each shape's time per note and share of tries with a mistake, over its newest tries. */
export function chordStats(tries: readonly ChordTry[]): Map<string, ShapeStats> {
  const by = new Map<string, ChordTry[]>();
  for (const t of tries) {
    const list = by.get(t.shape);
    if (list) list.push(t);
    else by.set(t.shape, [t]);
  }
  return new Map(
    [...by].map(([id, all]) => {
      const list = all.slice(-STATS_WINDOW);
      const timed = list.filter((t) => !t.interrupted);
      const meanMs = timed.length ? timed.reduce((s, t) => s + perNote(t), 0) / timed.length : null;
      return [id, { n: list.length, total: all.length, meanMs, errorRate: list.filter((t) => t.wrong || t.shown).length / list.length }];
    }),
  );
}
