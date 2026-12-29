import { describe, expect, it } from 'vitest';
import { LANE, LaneMotion, LaneScroll, laneSpots } from '../web/src/lib/lane';

const DT = 1 / 120;

/** Play answers `gaps` seconds apart; collect the scroll's speed and lag between answers. */
function play(gaps: number[]) {
  const m = new LaneMotion(0);
  let t = 0;
  const speeds: number[] = [];
  const lags: number[] = [];
  const settle: number[] = [];
  gaps.forEach((gap, i) => {
    m.advance(i + 1, t);
    let settledAt: number | null = null;
    for (let s = 0; s < gap; s += DT) {
      m.step(DT);
      t += DT;
      if (settledAt === null && m.head - m.pos < 0.02) settledAt = s;
      if (i >= 6) {
        speeds.push(m.v);
        lags.push(m.head - m.pos);
      }
      expect(m.pos).toBeLessThanOrEqual(m.head);
    }
    if (i >= 6) settle.push(settledAt ?? Infinity);
  });
  return { speeds, lags, settle, m };
}

describe('LaneMotion', () => {
  it('a slow player: the next note glides in gently, then waits', () => {
    const { settle, speeds } = play(Array(15).fill(2.5));
    for (const s of settle) expect(s).toBeLessThanOrEqual(LANE.glideMax);
    expect(Math.max(...speeds)).toBeLessThan(2.5); // notes per second at the peak
    expect(Math.min(...speeds)).toBe(0); // it stops and waits
  });

  /** Peak speed of the glide after one answer, `wait` seconds after a run of answers `gap` apart. */
  function peakAfter(gap: number, wait: number) {
    const m = new LaneMotion(0);
    let t = 0;
    for (let i = 1; i <= 10; i++) {
      m.advance(i, t);
      for (let s = 0; s < gap; s += DT) m.step(DT);
      t += gap;
    }
    while (m.step(DT));
    m.advance(11, t - gap + wait);
    let peak = 0;
    while (m.step(DT)) peak = Math.max(peak, m.v);
    return peak;
  }

  it('taking longer to answer never makes the next glide faster', () => {
    for (const gap of [0.3, 0.6, 1.2]) {
      const peaks = [gap, 1, 2, 4, 8].map((wait) => peakAfter(gap, wait));
      for (let i = 1; i < peaks.length; i++) expect(peaks[i]).toBeLessThanOrEqual(peaks[i - 1] + 1e-9);
    }
  });

  it('answering before the note has arrived makes the lane hurry, not lag', () => {
    const alone = new LaneMotion(0);
    alone.advance(1, 0);
    const ahead = new LaneMotion(0);
    ahead.advance(1, 0);
    for (let s = 0; s < 0.2; s += DT) {
      alone.step(DT);
      ahead.step(DT);
    }
    ahead.advance(2, 0.2); // the next one, before the first has landed
    let peakAlone = 0;
    let peakAhead = 0;
    for (let s = 0; s < 0.4; s += DT) {
      alone.step(DT);
      ahead.step(DT);
      peakAlone = Math.max(peakAlone, alone.v);
      peakAhead = Math.max(peakAhead, ahead.v);
    }
    expect(peakAhead).toBeGreaterThan(peakAlone);
    expect(peakAhead).toBeLessThan(5); // but no lurch
  });

  it('never overshoots or runs backwards', () => {
    const m = new LaneMotion(0);
    const hits = [0, 0.1, 0.15, 0.6, 0.65, 2, 2.05, 2.1, 2.15, 2.2];
    let t = 0;
    let prev = 0;
    hits.forEach((h, i) => {
      while (t < h) {
        m.step(DT);
        t += DT;
        expect(m.pos).toBeGreaterThanOrEqual(prev - 1e-9);
        expect(m.pos).toBeLessThanOrEqual(m.head + 1e-9);
        prev = m.pos;
      }
      m.advance(i + 1, h);
    });
  });

  it('never jumps: one answer moves the lane over several frames', () => {
    const m = new LaneMotion(0);
    m.advance(1, 0);
    m.step(DT);
    expect(m.pos).toBeGreaterThan(0);
    expect(m.pos).toBeLessThan(0.1);
  });

  it('a fast player: the lane keeps moving at about their pace', () => {
    const gap = 0.5; // 120 notes per minute
    const { speeds, lags } = play(Array(30).fill(gap));
    const mean = speeds.reduce((a, b) => a + b, 0) / speeds.length;
    expect(mean).toBeCloseTo(1 / gap, 1);
    expect(Math.min(...speeds)).toBeGreaterThan(0.6 / gap); // never stops between notes
    expect(Math.max(...lags)).toBeLessThan(1.3); // the current note stays near the hit spot
  });

  it('speeding up speeds the scroll up', () => {
    const slow = play(Array(20).fill(0.8)).speeds;
    const fast = play(Array(20).fill(0.4)).speeds;
    const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    expect(mean(fast)).toBeGreaterThan(1.8 * mean(slow));
  });

  it('a long gap resets the pace', () => {
    const m = new LaneMotion(0);
    m.advance(1, 0);
    m.advance(2, 0.4);
    expect(m.pace).not.toBeNull();
    m.advance(3, 10);
    expect(m.pace).toBeNull();
  });

  it('reset jumps straight there', () => {
    const m = new LaneMotion(0);
    m.advance(1, 0);
    m.reset(7);
    expect(m.pos).toBe(7);
    expect(m.step(DT)).toBe(false);
  });
});

describe('LaneScroll', () => {
  type Item = { id: number };
  const queue = (first: number) => Array.from({ length: 7 }, (_, i): Item => ({ id: first + i }));
  const settle = (l: LaneScroll<Item>) => {
    let items: Item[] | null = null;
    for (let next = l.step(DT); next; next = l.step(DT)) items = next;
    return items;
  };

  it('keeps a played item until it has slid off', () => {
    const l = new LaneScroll<Item>((i) => i.id, 0.8);
    l.follow(queue(0), 0, 0);
    expect(l.step(DT)).toEqual(queue(0));
    expect(l.step(DT)).toBeNull(); // nothing moves
    l.follow(queue(1), 1, 1);
    expect(l.step(DT)![0]).toEqual({ id: 0 });
    expect(settle(l)).toEqual(queue(1));
  });

  it('moves on by one per note where items hold two, as the intervals do', () => {
    const l = new LaneScroll<Item>((i) => 2 * i.id, 2.2);
    l.follow(queue(3), 6, 0);
    l.follow(queue(3), 7, 1); // the root: same queue
    expect(settle(l)).toEqual(queue(3));
    expect(l.motion.pos).toBe(7);
    l.follow(queue(4), 8, 2); // the interval
    expect(settle(l)).toEqual([{ id: 3 }, ...queue(4)]); // both its notes are still in view
    expect(l.motion.pos).toBe(8);
  });

  it('runs at a player\'s speed, whichever note of an item they are on', () => {
    const l = new LaneScroll<Item>((i) => 2 * i.id, 2.2);
    const gap = 0.4;
    let from = 0;
    for (let n = 0; n <= 30; n++) {
      if (n === 10) from = l.motion.pos;
      l.follow(queue(n >> 1), n, n * gap);
      for (let s = 0; s < gap - DT / 2; s += DT) {
        l.step(DT);
        if (n >= 10) expect(l.motion.v).toBeGreaterThan(0.5 / gap); // never stops
      }
    }
    expect((l.motion.pos - from) / (21 * gap)).toBeCloseTo(1 / gap, 1);
  });

  it('jumps to a fresh queue, and with reduced motion', () => {
    const l = new LaneScroll<Item>((i) => i.id, 1);
    l.follow(queue(0), 0, 0);
    l.follow(queue(9), 9, 1);
    expect(l.step(DT)).toEqual(queue(9));
    expect(l.motion.pos).toBe(9);
    l.follow(queue(10), 10, 2);
    l.step(DT, true);
    expect(l.motion.pos).toBe(10);
  });
});

describe('where the notes go', () => {
  const SLOPE = 0.08;
  const slots = [1.42, 2.9, 1.42, 2.2, 3.4, 1.5, 1.42];

  it('puts the tops on a straight line, whatever the widths and at any point of a slide', () => {
    for (const f of [0, 0.25, 0.7, 1]) {
      for (const s of laneSpots(slots, 0, f, SLOPE).slice(1)) expect(s.size).toBeCloseTo(1 - SLOPE * s.x, 9);
    }
    expect(laneSpots(slots, 0, 0, SLOPE)[0]).toEqual({ x: -0, size: 1 });
  });

  it('sets the notes side by side, each in its own room', () => {
    const spots = laneSpots(slots, 0, 0, SLOPE);
    for (let i = 1; i < slots.length; i++) {
      const [a, b] = [spots[i - 1], spots[i]];
      expect(b.x - a.x).toBeCloseTo((slots[i - 1] * a.size + slots[i] * b.size) / 2, 9);
      expect(b.size).toBeLessThan(a.size);
    }
  });

  it('slides without a jump, at an even speed for notes of one width', () => {
    // One note over is where the next one starts from.
    const end = laneSpots(slots, 1, 1, SLOPE);
    const start = laneSpots(slots, 2, 0, SLOPE);
    for (let i = 2; i < slots.length; i++) {
      expect(end[i].x).toBeCloseTo(start[i].x, 9);
      expect(end[i].size).toBeCloseTo(start[i].size, 9);
    }
    const even = Array(8).fill(1.42);
    const xs: number[] = [];
    for (let pos = 0; pos < 5; pos += 0.01) xs.push(laneSpots(even, Math.floor(pos), pos % 1, SLOPE)[6].x);
    const steps = xs.slice(1).map((x, i) => xs[i] - x);
    for (let i = 1; i < steps.length; i++) expect(Math.abs(steps[i] / steps[i - 1] - 1)).toBeLessThan(0.01);
  });
});
