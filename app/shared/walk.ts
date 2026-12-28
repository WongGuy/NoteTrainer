// The All box's queue: notes asked on a string, 12 frets across every string. A
// bag of every square would outlast a session, so the queue is a walk instead.
// Every note asked, each square runs up a debt equal to its share of the notes
// (more for the slow and missed ones); being asked pays it off. The next square
// is drawn at random, favoring those owed a turn, those near the fretting hand,
// and those on the way to the square most in need of one. Pure functions only.

import {
  MAX_COPIES,
  MIN_COPIES,
  PER_NOTE,
  boxCells,
  needWeights,
  spelledKey,
  spellings,
  summarize,
  type Cell,
  type CellStats,
  type FretBox,
  type FretTry,
  type Spelling,
} from './fretboard';

/** Frets the hand covers without moving. */
export const HAND_FRETS = 4;

/** Where the hand is: the lowest fret it covers (null: not on the neck yet). */
export type Hand = number | null;

/**
 * The hand after playing a fret, moved no further than it must, and how many
 * frets it moved (null: its first note). An open string needs no hand.
 */
export function moveHand(hand: Hand, fret: number): { hand: Hand; shift: number | null } {
  if (fret === 0) return { hand, shift: hand === null ? null : 0 };
  // The first note could be under any finger: the hand reaches one fret below it.
  if (hand === null) return { hand: Math.max(1, fret - 1), shift: null };
  const to = fret < hand ? fret : Math.max(hand, fret - HAND_FRETS + 1);
  return { hand: to, shift: Math.abs(to - hand) };
}

/** Each answer's hand shift, from answers in the order played: each session's hand starts anew. */
export function handShifts(answers: readonly { segmentId: string; fret: number }[]): (number | null)[] {
  const hands = new Map<string, Hand>();
  return answers.map(({ segmentId, fret }) => {
    const { hand, shift } = moveHand(hands.get(segmentId) ?? null, fret);
    hands.set(segmentId, hand);
    return shift;
  });
}

/** Tries of one kind of shift needed before their times are evened out. */
const MIN_SHIFT_TRIES = 10;
/** Kinds of shift with a usual time of their own: none, 1-2 frets, more. */
const shiftKind = (shift: number) => (shift === 0 ? 0 : shift <= 2 ? 1 : 2);

/**
 * Stats per square and name (by spelledKey), with each time measured against the
 * usual one for its hand shift, so a square isn't slow for being far from the last.
 */
export function fairStats(tries: ReadonlyMap<string, readonly FretTry[]>): Map<string, CellStats> {
  const timed = [...tries.values()].flat().filter((t) => !t.interrupted && t.shift != null);
  const mean = (list: readonly FretTry[]) => list.reduce((s, t) => s + t.ms, 0) / list.length;
  const overall = timed.length ? mean(timed) : 0;
  const factor = [0, 1, 2].map((kind) => {
    const list = timed.filter((t) => shiftKind(t.shift!) === kind);
    const usual = list.length >= MIN_SHIFT_TRIES ? mean(list) : 0;
    return usual > 0 ? overall / usual : 1;
  });
  const fair = (t: FretTry) => (t.shift == null ? t : { ...t, ms: t.ms * factor[shiftKind(t.shift)] });
  return new Map([...tries].map(([key, list]) => [key, summarize(list.map(fair))]));
}

/** A square, and the name to ask it as. */
export interface SquareAsk {
  name: string;
  cell: Cell;
}

const askKey = ({ name, cell }: SquareAsk) => spelledKey(cell.string, cell.fret, name);

/** Every square of the box the note set asks, under each name it goes by. */
export function squareAsks(box: FretBox, spelling: Spelling, tuning: readonly number[]): SquareAsk[] {
  return boxCells(box, tuning).flatMap((cell) => spellings(cell.midi, spelling).map((name) => ({ name, cell })));
}

/** How strongly a debt pulls: a square owed one turn is e^PULL times as likely as one owed none. */
const PULL = 2.5;
/** How freely the hand moves: each fret of shift makes a square e^(1/REACH) times less likely. */
const REACH = 0.8;
/**
 * How strongly the walk heads for its goal, the square most in need of a turn:
 * each fret of shift toward it is e^TOWARD times as likely, each fret away as
 * much less.
 */
const TOWARD = 0.9;
/** Of goals about as needy, the nearer: what each fret away takes off a goal's need. */
const GOAL_REACH = 0.1;
/** The furthest apart two fretted notes in a row can be: 4 is fret 1 to fret 5. The hand never moves further either. */
export const MAX_JUMP = 4;
/**
 * The walk is also on a leash, so it crosses the neck gradually, not in jump
 * after jump: for each note further back than the last, a fretted note can be
 * this many frets further from it than MAX_JUMP. Half: a fret more per two notes.
 */
export const LEASH_SLACK = 0.5;
/** How many fretted notes back the leash looks. */
export const LEASH_NOTES = 8;
/** Skipping strings costs a little too: this many frets of shift for each one skipped. */
const STRING_SKIP = 0.25;
/** Pitches just asked aren't asked again until this many others have been. */
const RECENT = 4;

export class DebtWalk {
  /** Turns owed (negative: asked more than its share), by askKey. */
  private readonly debt = new Map<string, number>();
  private readonly squares: SquareAsk[][];
  private hand: Hand = null;
  /** The last LEASH_NOTES fretted notes' frets, newest first (open strings left out). */
  private frets: number[] = [];
  private recent: Cell[] = [];
  /** Drawn but not answered yet, oldest first. */
  private waiting: string[] = [];

  constructor(asks: readonly SquareAsk[]) {
    const by = new Map<string, SquareAsk[]>();
    for (const a of asks) {
      this.debt.set(askKey(a), 0);
      const square = `${a.cell.string}:${a.cell.fret}`;
      by.set(square, [...(by.get(square) ?? []), a]);
    }
    this.squares = [...by.values()];
  }

  /** The note at the front of the queue was played. */
  answered() {
    this.waiting.shift();
  }

  /** A new session: notes left in the last one's queue are owed again, and the walk can begin anywhere. */
  restart() {
    for (const key of this.waiting) this.debt.set(key, this.debt.get(key)! + 1);
    this.waiting = [];
    this.recent = [];
    this.hand = null;
    this.frets = [];
  }

  /** The next note, from the stats as they stand (by spelledKey). */
  next(stats: ReadonlyMap<string, CellStats>, rng: () => number = Math.random): SquareAsk {
    const need = needWeights([...this.debt.keys()], stats);
    const needs = this.squares.map((names) => names.reduce((s, a) => s + need.get(askKey(a))!, 0) / names.length);
    const average = needs.reduce((s, n) => s + n, 0) / needs.length;
    // The same limits as a bag's: a quarter to twice the average share.
    const weights = needs.map((n) => Math.min(MAX_COPIES, Math.max(MIN_COPIES, (PER_NOTE * n) / average)));
    const total = weights.reduce((s, w) => s + w, 0);
    // How much each square needs a turn, wherever it is: its weight and its debt. A log, so that a long debt can't overflow.
    const wants = this.squares.map((names, i) => {
      const sum = names.reduce((s, a) => s + need.get(askKey(a))!, 0);
      let owed = 0;
      for (const a of names) {
        const key = askKey(a);
        const debt = this.debt.get(key)! + ((weights[i] / total) * need.get(key)!) / sum;
        this.debt.set(key, debt);
        owed += debt;
      }
      return Math.log(weights[i]) + PULL * owed;
    });

    const away = (hand: Hand, i: number) => moveHand(hand, this.squares[i][0].cell.fret).shift ?? 0;
    const goals = wants.map((w, i) => w - GOAL_REACH * away(this.hand, i));
    const goal = goals.indexOf(Math.max(...goals));
    // No pull while every square needs a turn about as much.
    const lead = Math.min(1, Math.max(0, wants[goal] - wants.reduce((s, w) => s + w, 0) / wants.length));
    const last = this.recent.at(-1);
    const scores = this.squares.map(([{ cell }], i) => {
      const skipped = last ? Math.max(0, Math.abs(cell.string - last.string) - 1) : 0;
      const closer = this.hand === null ? 0 : away(this.hand, goal) - away(moveHand(this.hand, cell.fret).hand, goal);
      return wants[i] + TOWARD * lead * closer - (away(this.hand, i) + STRING_SKIP * skipped) / REACH;
    });
    // Never empty: the last fretted note's own square is in reach.
    const inReach = (fret: number) => fret === 0 || this.frets.every((f, back) => Math.abs(fret - f) <= MAX_JUMP + LEASH_SLACK * back);
    const near = this.squares.map((_, i) => i).filter((i) => inReach(this.squares[i][0].cell.fret));
    const fresh = near.filter((i) => !this.recent.some((c) => c.midi === this.squares[i][0].cell.midi));
    const options = fresh.length ? fresh : near;
    const top = Math.max(...options.map((i) => scores[i]));
    const odds = options.map((i) => Math.exp(scores[i] - top));
    let r = rng() * odds.reduce((s, o) => s + o, 0);
    const at = odds.findIndex((o) => (r -= o) < 0);
    const names = this.squares[options[at < 0 ? options.length - 1 : at]];

    // Of the square's names, the one owed the most; at random when equal.
    const most = Math.max(...names.map((a) => this.debt.get(askKey(a))!));
    const tied = names.filter((a) => this.debt.get(askKey(a))! > most - 1e-9);
    const ask = tied[Math.min(tied.length - 1, Math.floor(rng() * tied.length))];
    const key = askKey(ask);
    this.debt.set(key, this.debt.get(key)! - 1);
    this.waiting.push(key);
    this.recent = [...this.recent, ask.cell].slice(-RECENT);
    this.hand = moveHand(this.hand, ask.cell.fret).hand;
    if (ask.cell.fret > 0) this.frets = [ask.cell.fret, ...this.frets].slice(0, LEASH_NOTES);
    return ask;
  }
}
