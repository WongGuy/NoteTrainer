import { describe, expect, it } from 'vitest';
import { LANE, LaneMotion } from '../web/src/lib/lane';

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
