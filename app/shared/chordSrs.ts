// When each chord shape comes back: FSRS (github.com/open-spaced-repetition), as
// Anki has it, graded by how the shape was played instead of by the player.
//
// Nothing here is saved. A deck is worked out from the answers, oldest first, as
// every other stat is, so it is the same on every computer and the rules can change
// without losing anything learned.

import { fsrs, type FSRSState, type Grade } from 'ts-fsrs';
import { chordShape, type ChordShape } from './chordShapes';
import { treeChord } from './chordTree';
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
  /** New shapes come in while fewer than this are unsettled: not yet known, or due. */
  room: 12,
  /** One in this many is new, while others are due. */
  newEvery: 3,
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

/** The shapes that may be asked, and how every shape played stands. */
export class ChordDeck {
  /** Skipped shapes keep theirs: what was known of them is still there when they are back. */
  readonly cards = new Map<string, ChordCard>();
  private asked: Set<string>;
  /** The day it stands at, and times each shape was played on it. */
  day = -Infinity;
  readonly plays = new Map<string, number>();

  /** Times per note of the last clean tries: picked, and strummed. */
  private paces: Record<'picked' | 'strummed', number[]> = { picked: [], strummed: [] };

  constructor(
    /** In the order new ones come. Skipped ones are left out. */
    readonly shapes: readonly ChordShape[],
    private tzOffsetMin: number,
  ) {
    this.asked = new Set(shapes.map((s) => s.id));
  }

  /** Whether a shape may be asked. */
  has = (id: string): boolean => this.asked.has(id);

  /** The cards of the shapes met that may be asked. */
  private met(): ChordCard[] {
    return [...this.cards.values()].filter((c) => this.has(c.shape.id));
  }

  private isDue = (c: ChordCard) => this.day > c.day && this.day >= c.due;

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
    this.plays.clear();
  }

  /** The next try, in the order they were played. */
  add(t: ChordTry) {
    this.to(t.at);
    const grade = this.grade(t);
    const card = this.cards.get(t.shape);
    this.plays.set(t.shape, (this.plays.get(t.shape) ?? 0) + 1);
    if (!t.wrong && !t.shown && !t.interrupted) this.paces[played(t)] = [...this.paces[played(t)], perNote(t)].slice(-SRS.paceTries);

    if (!card) {
      // How a new shape went the first time says how much more of it today needs.
      const steps = grade === AGAIN ? 2 : grade === HARD ? 1 : 0;
      const shape = chordShape(t.shape)!;
      this.put({ shape, memory: model.next_state(null, 0, grade), day: this.day, due: 0, steps, held: false, lapsed: false });
    } else if (this.day > card.day) {
      const held = grade > AGAIN;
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

  /** Shapes due today, the one likeliest forgotten first. */
  dueNow(): ChordCard[] {
    const recall = (c: ChordCard) => model.forgetting_curve(this.day - c.day, c.memory.stability);
    return this.met().filter(this.isDue).sort((a, b) => recall(a) - recall(b));
  }

  /** Shapes failed or fumbled today and not yet back in hand. */
  learningNow(): ChordCard[] {
    return this.met().filter((c) => c.steps && c.day === this.day);
  }

  /** Shapes that haven't been played, in order. */
  open(): ChordShape[] {
    return this.shapes.filter((s) => !this.cards.has(s.id));
  }

  /** Shapes to practise: those met. Weakest first. */
  practised(): ChordCard[] {
    return this.met().sort((a, b) => a.memory.stability - b.memory.stability);
  }

  /** How many more new ones may come in now, going by these shapes. */
  room(among: (s: ChordShape) => boolean = () => true): number {
    return Math.max(0, SRS.room - this.met().filter((c) => among(c.shape) && (this.isDue(c) || this.progress(c.shape.id) !== 'known')).length);
  }

  /** How far a shape has got. Known: recalled on a day after the one it was met on. */
  progress(id: string): 'new' | 'learning' | 'known' {
    const c = this.cards.get(id);
    return !c ? 'new' : c.held && !c.lapsed ? 'known' : 'learning';
  }
}

/** The deck of `shapes`, as `tries` (oldest first, of any shape) left it. */
export function chordDeck(tries: readonly ChordTry[], shapes: readonly ChordShape[], now: number, tzOffsetMin: number): ChordDeck {
  const deck = new ChordDeck(shapes, tzOffsetMin);
  for (const t of tries) deck.add(t);
  deck.to(now);
  return deck;
}

/** The chord a shape is of. */
const chordOf = (s: ChordShape) => treeChord(s.id)?.id ?? s.type;

/**
 * What a session asks next: shapes being learned as they come back, what is due, new
 * ones while there is room, then practice, the weakest most often. That is from every
 * chord (the mix), only from those picked, or from each in turn. Picked chords have room
 * of their own, so they can be started however full the mix is. It only ends when there
 * is nothing that may be asked.
 */
export class ChordQueue {
  /** Asked for, and not yet played. */
  private queued: string[] = [];
  private asked = 0;
  /** Turns the picked chords had, and the mix. */
  private turns = { own: 0, mix: 0 };
  private played = 0;
  private last: ChordShape | null = null;
  /** When a shape comes back, as its place in the session. */
  private back = new Map<string, number>();
  /** Asked as new, and not yet played. */
  private fresh = new Set<string>();
  /** The picked chords' shapes, a shape of each in turn. */
  private picked: ChordShape[];

  constructor(
    private deck: ChordDeck,
    /** The shapes of each chord picked. None: just the mix. */
    private picks: readonly (readonly ChordShape[])[] = [],
    /** The mix takes every other turn from the picked chords. */
    private others = false,
  ) {
    const most = Math.max(0, ...picks.map((p) => p.length));
    this.picked = [...new Set(Array.from({ length: most }, (_, i) => picks.flatMap((p) => p[i] ?? [])).flat())].filter((s) => deck.has(s.id));
  }

  next(): ChordShape | null {
    const own = () => this.draw('own', this.isPicked, this.picked);
    const mix = () => this.draw('mix', this.isOther, this.deck.shapes);
    const mixed = !this.picks.length || this.others;
    const shape = !mixed ? own() : this.asked % 2 ? (mix() ?? own()) : (own() ?? mix());
    if (!shape) return null;
    if (!this.deck.cards.has(shape.id)) this.fresh.add(shape.id);
    this.queued.push(shape.id);
    this.last = shape;
    this.asked++;
    return shape;
  }

  /** The shape at the front was played, and the deck knows. */
  done() {
    const id = this.queued.shift()!;
    const steps = this.deck.cards.get(id)?.steps ?? 0;
    // A new one comes back once even when it went well.
    const wait = steps ? SRS.steps[SRS.steps.length - steps] : this.fresh.has(id) ? SRS.steps[0] : 0;
    this.fresh.delete(id);
    if (wait) this.back.set(id, this.played + wait);
    else this.back.delete(id);
    this.played++;
  }

  private isPicked = (s: ChordShape) => this.picked.includes(s);
  private isOther = (s: ChordShape) => !this.isPicked(s);
  private waits = (id: string) => this.queued.includes(id);

  /** Shapes to come back, the soonest first. One left from an earlier session today is ready now. */
  private returning(): { shape: ChordShape; ready: boolean }[] {
    const places = new Map(this.deck.learningNow().map((c) => [c.shape.id, 0]));
    for (const [id, place] of this.back) if (this.deck.has(id)) places.set(id, place);
    return [...places].sort((a, b) => a[1] - b[1]).map(([id, place]) => ({ shape: chordShape(id)!, ready: place <= this.asked }));
  }

  /** Too many on the go to start another. */
  private full(among: (s: ChordShape) => boolean): boolean {
    // One asked again already is as good as done.
    const back = this.returning().filter((r) => !this.waits(r.shape.id)).map((r) => r.shape);
    const onTheGo = [...back, ...[...this.fresh].map((id) => chordShape(id)!)];
    return onTheGo.filter(among).length >= SRS.learning;
  }

  /** The next of some shapes, in the order new ones come. */
  private draw(whose: 'own' | 'mix', among: (s: ChordShape) => boolean, shapes: readonly ChordShape[]): ChordShape | null {
    const { deck } = this;
    const turn = this.turns[whose]++;
    const back = this.returning().filter((r) => among(r.shape) && !this.waits(r.shape.id));
    const ready = back.find((r) => r.ready && r.shape !== this.last);
    if (ready) return ready.shape;

    const due = deck.dueNow().map((c) => c.shape).filter((s) => among(s) && !this.waits(s.id));
    // The mix has less room for what was met of the picked chords; they only mind their own.
    const counts = whose === 'own' ? among : undefined;
    const coming = [...this.fresh].filter((id) => !counts || counts(chordShape(id)!)).length;
    const room = deck.room(counts) > coming && !this.full(among);
    const fresh = room ? shapes.find((s) => among(s) && !deck.cards.has(s.id) && !this.waits(s.id)) : undefined;
    if (fresh && (!due.length || turn % SRS.newEvery === SRS.newEvery - 1)) return fresh;
    // Not the same chord twice in a row, if there is another.
    if (due.length) return due.find((s) => !this.last || chordOf(s) !== chordOf(this.last)) ?? due[0];
    // Nothing else to put between a shape and its return: early is fine, straight after itself isn't.
    const early = this.practice(among) ?? back.find((r) => r.shape !== this.last)?.shape ?? back[0]?.shape;
    // With next to nothing to ask, what is waiting to be played is asked again.
    return early ?? shapes.find((s) => among(s) && s !== this.last) ?? shapes.find(among) ?? null;
  }

  /** A shape already met: the least stable come up to three times as often as the most. */
  private practice(among: (s: ChordShape) => boolean): ChordShape | null {
    const { deck } = this;
    const all = deck.practised().filter((c) => among(c.shape));
    let best: ChordShape | null = null;
    let least = Infinity;
    all.forEach(({ shape, steps }, i) => {
      if (steps || this.back.has(shape.id) || shape === this.last) return;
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
