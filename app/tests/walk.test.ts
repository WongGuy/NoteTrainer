import { describe, expect, it } from 'vitest';
import { spelledKey, type CellStats, type FretBox, type FretTry, type Spelling } from '../shared/fretboard';
import { INSTRUMENTS } from '../shared/instruments';
import { DebtWalk, LEASH_NOTES, LEASH_SLACK, MAX_JUMP, fairStats, handShifts, moveHand, squareAsks, type Hand, type SquareAsk } from '../shared/walk';
import { pitchClass } from '../shared/theory';

function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const { tuning } = INSTRUMENTS.guitar;
const BOX: FretBox = { loString: 1, hiString: 6, loFret: 3, hiFret: 14 };
const square = (a: SquareAsk) => `${a.cell.string}:${a.cell.fret}`;
const key = (a: SquareAsk) => spelledKey(a.cell.string, a.cell.fret, a.name);
const stat = (meanMs: number, errorRate = 0): CellStats => ({ n: 30, meanMs, errorRate });

function play(walk: DebtWalk, n: number, stats: ReadonlyMap<string, CellStats>, rng: () => number): SquareAsk[] {
  return Array.from({ length: n }, () => {
    const a = walk.next(stats, rng);
    walk.answered();
    return a;
  });
}

function shifts(asks: readonly SquareAsk[]): number[] {
  let hand: Hand = null;
  return asks.map((a) => {
    const moved = moveHand(hand, a.cell.fret);
    hand = moved.hand;
    return moved.shift ?? 0;
  });
}
/** Frets between each fretted note and the one before it. */
function jumps(asks: readonly SquareAsk[]): number[] {
  const frets = asks.map((a) => a.cell.fret).filter((f) => f > 0);
  return frets.slice(1).map((f, i) => Math.abs(f - frets[i]));
}
const mean = (l: readonly number[]) => l.reduce((s, v) => s + v, 0) / l.length;

describe('the hand', () => {
  it('moves no further than it must, and not at all for an open string', () => {
    expect(moveHand(null, 7)).toEqual({ hand: 6, shift: null });
    expect(moveHand(5, 8)).toEqual({ hand: 5, shift: 0 });
    expect(moveHand(5, 10)).toEqual({ hand: 7, shift: 2 });
    expect(moveHand(5, 3)).toEqual({ hand: 3, shift: 2 });
    expect(moveHand(5, 0)).toEqual({ hand: 5, shift: 0 });
  });

  it('starts anew each session', () => {
    const at = (segmentId: string, fret: number) => ({ segmentId, fret });
    expect(handShifts([at('a', 5), at('a', 10), at('b', 1), at('b', 2)])).toEqual([null, 3, null, 0]);
  });
});

describe('squareAsks', () => {
  it('holds each note once per string, under each name asked', () => {
    const count = (s: Spelling) => squareAsks(BOX, s, tuning).length;
    expect([count('natural'), count('flat'), count('all')]).toEqual([42, 72, 102]);
    for (let s = 1; s <= 6; s++) {
      const pcs = squareAsks(BOX, 'flat', tuning).filter((a) => a.cell.string === s).map((a) => pitchClass(a.name));
      expect(new Set(pcs).size).toBe(12);
    }
  });
});

describe('fairStats', () => {
  const tries = (fret: number, ms: number, shift: number | null, n = 10): FretTry[] =>
    Array.from({ length: n }, (_, i) => ({ string: 1, fret, name: 'A', at: i, ms, interrupted: false, wrong: 0, shift }));

  it('does not call a square slow for being far from the last note', () => {
    const got = fairStats(new Map([['near', tries(5, 1000, 0)], ['far', tries(12, 3000, 5)]]));
    expect(got.get('far')!.meanMs).toBeCloseTo(got.get('near')!.meanMs!);
  });

  it('still tells squares reached the same way apart', () => {
    const got = fairStats(new Map([['fast', tries(5, 1000, 0)], ['slow', tries(6, 3000, 0)]]));
    expect(got.get('slow')!.meanMs! / got.get('fast')!.meanMs!).toBeCloseTo(3);
  });

  it('leaves times alone with few tries of a shift, or none known', () => {
    const got = fairStats(new Map([['a', tries(5, 1000, 0)], ['b', tries(12, 3000, 5, 3)], ['c', tries(9, 2000, null)]]));
    expect(got.get('b')!.meanMs).toBe(3000);
    expect(got.get('c')!.meanMs).toBe(2000);
  });
});

describe('DebtWalk', () => {
  const asks = squareAsks(BOX, 'flat', tuning);

  it('stays near the hand', () => {
    const got = shifts(play(new DebtWalk(asks), 3000, new Map(), seeded(1)));
    expect(mean(got)).toBeLessThan(0.6);
  });

  it('never jumps more than MAX_JUMP frets, even for a weak square in the far corner, and still gets there', () => {
    const stats = new Map(asks.map((a) => [key(a), square(a) === '1:14' ? stat(4000, 0.5) : stat(1300)]));
    for (const seed of [1, 2, 3]) {
      const got = play(new DebtWalk(asks), 5000, stats, seeded(seed));
      expect(Math.max(...jumps(got))).toBe(MAX_JUMP);
      expect(Math.max(...shifts(got))).toBeLessThanOrEqual(MAX_JUMP);
      // Twice the average share, as for any weak square.
      expect(got.filter((a) => square(a) === '1:14').length / (5000 / 72)).toBeGreaterThan(1.7);
    }
  });

  it('reaches every square, the edges as often as the middle', () => {
    for (const seed of [1, 2, 3]) {
      const rng = seeded(seed);
      const walk = new DebtWalk(asks);
      expect(new Set(play(walk, 300, new Map(), rng).map(square)).size).toBe(72);
      const counts = new Map<string, number>();
      for (const a of play(walk, 7200, new Map(), rng)) counts.set(square(a), (counts.get(square(a)) ?? 0) + 1);
      expect(Math.min(...counts.values())).toBeGreaterThan(90);
      expect(Math.max(...counts.values())).toBeLessThan(110);
    }
  });

  it('never asks a pitch among the last four again', () => {
    const got = play(new DebtWalk(asks), 2000, new Map(), seeded(4)).map((a) => a.cell.midi);
    got.forEach((m, i) => expect(got.slice(Math.max(0, i - 4), i)).not.toContain(m));
  });

  it('asks slow and missed squares more, in short sessions too, and still stays near the hand', () => {
    const weak = new Set(['1:14', '6:3', '3:8', '4:12', '2:5', '5:10']);
    const stats = new Map(asks.map((a) => [key(a), weak.has(square(a)) ? stat(3000, 0.3) : stat(1500)]));
    const share = (got: SquareAsk[]) => got.filter((a) => weak.has(square(a))).length / got.length;
    const even = weak.size / 72;
    // The limit: twice the average share.
    expect(share(play(new DebtWalk(asks), 5000, stats, seeded(5))) / even).toBeGreaterThan(1.8);
    const rng = seeded(6);
    const short = Array.from({ length: 200 }, () => play(new DebtWalk(asks), 30, stats, rng));
    expect(mean(short.map(share)) / even).toBeGreaterThan(1.5);
    expect(mean(short.flatMap(shifts))).toBeLessThan(0.7);
  });

  it('measures a jump past an open string from the fretted note before it', () => {
    const nut = squareAsks({ loString: 1, hiString: 6, loFret: 0, hiFret: 11 }, 'flat', tuning);
    const got = play(new DebtWalk(nut), 5000, new Map(), seeded(10));
    expect(got.filter((a) => a.cell.fret === 0).length).toBeGreaterThan(300);
    expect(Math.max(...jumps(got))).toBe(MAX_JUMP);
  });

  it('crosses gradually between two weak patches, and still gets to both', () => {
    const weak = (a: SquareAsk) => a.cell.string % 2 === 0 && (a.cell.fret <= 4 || a.cell.fret >= 13);
    const stats = new Map(asks.map((a) => [key(a), weak(a) ? stat(4000) : stat(1300)]));
    for (const seed of [1, 2, 3]) {
      const got = play(new DebtWalk(asks), 5000, stats, seeded(seed));
      const frets = got.map((a) => a.cell.fret);
      for (let back = 1; back <= LEASH_NOTES; back++) {
        const far = Math.max(...frets.slice(back).map((f, i) => Math.abs(f - frets[i])));
        expect(far).toBeLessThanOrEqual(MAX_JUMP + LEASH_SLACK * (back - 1));
      }
      for (const low of [true, false]) {
        const share = got.filter((a) => weak(a) && a.cell.fret <= 4 === low).length / got.length;
        expect(share / (6 / 72)).toBeGreaterThan(1.7); // twice the average at most
      }
    }
  });

  it('heads for a weak square owed a turn, so it seldom waits long', () => {
    const stats = new Map(asks.map((a) => [key(a), square(a) === '1:14' ? stat(4000) : stat(1300)]));
    const waits: number[] = [];
    for (let seed = 1; seed <= 20; seed++) {
      let last = 0;
      play(new DebtWalk(asks), 1500, stats, seeded(seed)).forEach((a, i) => {
        if (square(a) !== '1:14') return;
        waits.push(i - last);
        last = i;
      });
    }
    waits.sort((a, b) => a - b);
    // About 84; without the pull toward it, about 119.
    expect(waits[Math.floor(waits.length * 0.95)]).toBeLessThan(100);
  });

  it('gives a black key asked both ways the same share as a natural, split between its names', () => {
    const got = play(new DebtWalk(squareAsks(BOX, 'all', tuning)), 7200, new Map(), seeded(7));
    const count = (name: string) => got.filter((a) => a.name === name).length;
    expect(count('A') / 600).toBeCloseTo(1, 1);
    expect((count('A#') + count('Bb')) / 600).toBeCloseTo(1, 1);
    expect(count('A#') / count('Bb')).toBeCloseTo(1, 1);
  });

  it('owes the notes left in the queue when a session ends', () => {
    const rng = seeded(8);
    const walk = new DebtWalk(asks);
    const played: string[] = [];
    for (let session = 0; session < 240; session++) {
      walk.restart();
      const queue = Array.from({ length: 7 }, () => walk.next(new Map(), rng));
      for (let i = 0; i < 30; i++) {
        played.push(square(queue.shift()!));
        walk.answered();
        queue.push(walk.next(new Map(), rng));
      }
    }
    const counts = asks.map((a) => played.filter((p) => p === square(a)).length);
    expect(Math.min(...counts)).toBeGreaterThan(85);
    expect(Math.max(...counts)).toBeLessThan(115);
  });

  it('walks a bass neck and naturals only', () => {
    const bass = squareAsks({ loString: 1, hiString: 4, loFret: 0, hiFret: 11 }, 'natural', INSTRUMENTS.bass.tuning);
    const got = play(new DebtWalk(bass), 1000, new Map(), seeded(9));
    expect(new Set(got.map(square)).size).toBe(28);
    expect(mean(shifts(got))).toBeLessThan(1);
  });
});
