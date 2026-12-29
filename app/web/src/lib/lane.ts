// Motion for the lanes (the note lane and the intervals' tab staff): a continuous scroll position that follows the index
// of the current note, so notes slide into place instead of jumping.
//
// Each answer plans one smooth glide (a cubic curve) from where the lane is, at
// the speed it is already going, to the new current note. Two rules keep it easy
// to follow:
// - The glide's length comes from the player's pace, and is never shorter for a
//   slower player. Someone taking their time gets a gentle slide that settles
//   and waits; a quick player gets glides that overlap, so the lane never stops
//   and runs at their speed.
// - Speed comes from distance: a note answered before it has arrived makes the
//   lane hurry to catch up, rather than lag.
//
// Pure logic (no DOM, but for onFrames), so it is unit-tested directly. Units: positions in notes,
// times in seconds.

export const LANE = {
  /** Longest glide: what a player taking their time sees (seconds). */
  glideMax: 0.65,
  /** Shortest glide, for very quick playing. */
  glideMin: 0.25,
  /** Glide length as a multiple of the player's pace. Above 1, glides overlap at speed. */
  glidePerPace: 1.3,
  /** Answers further apart than this (seconds) end a run: the pace starts over. */
  paceReset: 2.5,
  /** Weight of the newest gap in the pace estimate. */
  paceWeight: 0.35,
  /** The pace assumed before a run, so one quick pair of notes doesn't count as fast. */
  pacePrior: 1.0,
};

interface Glide {
  from: number;
  to: number;
  /** Speed at the start, notes per second. */
  v0: number;
  /** Length, seconds. */
  dur: number;
  /** Time into the glide, seconds. */
  at: number;
}

export class LaneMotion {
  /** Scroll position: the index sitting on the hit spot (fractional while moving). */
  pos: number;
  /** Index of the current note. */
  head: number;
  /** Scroll speed, notes per second. */
  v = 0;
  /** Smoothed seconds between answers; null before a run starts. */
  pace: number | null = null;
  private lastAdvance: number | null = null;
  private glide: Glide | null = null;

  constructor(head = 0) {
    this.pos = head;
    this.head = head;
  }

  /** Jump straight to `head`, forgetting speed and pace (new drill, resume, ...). */
  reset(head: number) {
    this.pos = this.head = head;
    this.v = 0;
    this.pace = null;
    this.lastAdvance = null;
    this.glide = null;
  }

  /** How long a glide lasts at the current pace. */
  get glideSec(): number {
    const g = this.pace === null ? LANE.glideMax : LANE.glidePerPace * this.pace;
    return Math.min(LANE.glideMax, Math.max(LANE.glideMin, g));
  }

  /** The current note moved on to `head` at time `t` (seconds). */
  advance(head: number, t: number) {
    if (this.lastAdvance !== null) {
      const gap = (t - this.lastAdvance) / Math.max(1, head - this.head);
      this.pace =
        gap > LANE.paceReset ? null : (1 - LANE.paceWeight) * (this.pace ?? LANE.pacePrior) + LANE.paceWeight * gap;
    }
    this.lastAdvance = t;
    this.head = head;
    const dist = head - this.pos;
    if (dist <= 0) return;
    const dur = this.glideSec;
    // Carry the current speed into the new glide, but not so much that it would overshoot.
    const v0 = Math.min(this.v, (3 * dist) / dur);
    this.glide = { from: this.pos, to: head, v0, dur, at: 0 };
  }

  /** Move the scroll on by `dt` seconds. Returns true if the position changed. */
  step(dt: number): boolean {
    const g = this.glide;
    if (!g) return false;
    g.at = Math.min(g.dur, g.at + Math.min(dt, 0.05));
    if (g.at >= g.dur) {
      this.pos = g.to;
      this.v = 0;
      this.glide = null;
      return true;
    }
    // Cubic Hermite: starts at `from` going v0, ends at `to` at rest.
    const u = g.at / g.dur;
    const d = g.to - g.from;
    const h01 = u * u * (3 - 2 * u);
    const h10 = u * (1 - u) * (1 - u);
    this.pos = Math.min(this.head, g.from + d * h01 + g.dur * g.v0 * h10);
    this.v = (d * 6 * u * (1 - u) + g.dur * g.v0 * (1 - u) * (1 - 3 * u)) / g.dur;
    return true;
  }
}

/**
 * What a lane draws: the queue, plus the items played but still sliding off,
 * scrolled by LaneMotion. Shared by the note lane and the intervals' tab staff,
 * so both speed up with the player in the same way.
 */
export class LaneScroll<T> {
  readonly motion = new LaneMotion();
  private played: T[] = [];
  private queue: readonly T[] = [];
  private head: number | null = null;
  private dirty = true;

  /**
   * `at`: an item's place on the lane, in notes. `keep`: how many notes past the
   * hit spot a played item is still drawn.
   */
  constructor(
    private at: (item: T) => number,
    private keep: number,
  ) {}

  /**
   * Follow the drill: `head` is the note to play now, `t` the time in seconds. A
   * step on by a note or two slides; anything else (a new drill, a fresh queue)
   * jumps straight there.
   */
  follow(queue: readonly T[], head: number, t: number) {
    if (!queue.length) return;
    if (this.head === null || head < this.head || head - this.head > 2) {
      this.motion.reset(head);
      this.played = [];
    } else if (head > this.head) {
      const first = this.at(queue[0]);
      this.played.push(...this.queue.filter((it) => this.at(it) < first && !this.played.some((p) => this.at(p) === this.at(it))));
      this.motion.advance(head, t);
    }
    this.head = head;
    this.queue = queue;
    this.dirty = true;
  }

  /** Draw again on the next frame even if nothing moves (the lane was resized). */
  redraw() {
    this.dirty = true;
  }

  /** Move on by `dt` seconds: the items to draw, or null if nothing changed. `still`: jump instead of sliding. */
  step(dt: number, still = false): T[] | null {
    const { motion } = this;
    if (still && motion.pos !== motion.head) motion.reset(motion.head);
    const moving = !still && motion.step(dt);
    this.played = this.played.filter((p) => this.at(p) - motion.pos > -this.keep);
    if (!moving && !this.dirty) return null;
    this.dirty = false;
    return [...this.played, ...this.queue];
  }
}

const smoothstep = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

export interface Spot {
  /** The item's middle, from the current one's place. */
  x: number;
  /** Relative to the current item's. */
  size: number;
}

/**
 * Where the note lane's items go and how big they are: side by side, each as much
 * smaller as it is further along, so their tops lie on a straight line.
 *
 * `slots`: the room each takes at full size. `at`: the item the lane is on, or
 * leaving. `f`: how far it has gone to the next one, 0 to 1. `slope`: size lost per
 * unit of distance. Slots and distances share a unit.
 */
export function laneSpots(slots: readonly number[], at: number, f: number, slope: number): Spot[] {
  const half = slots.map((s) => s / 2);
  /** An item's size, from the one before it: both sit on the line, their slots touching. */
  const after = (i: number, size: number) => (size * (1 - slope * half[i - 1])) / (1 + slope * half[i]);
  const spots: Spot[] = [];
  // Sizes shrink by a ratio per item, so between two items they do too: the lane
  // then moves as smoothly as the scroll.
  const next = at + 1 < slots.length ? after(at + 1, 1) : 1;
  spots[at] = { x: (f * Math.log(next)) / slope, size: 1 - 0.3 * smoothstep(f / 0.8) };
  for (let i = at + 1, size = next ** (1 - f); i < slots.length; i++) {
    if (i > at + 1) size = after(i, size);
    spots[i] = { x: (1 - size) / slope, size };
  }
  for (let i = at - 1; i >= 0; i--) spots[i] = { x: spots[i + 1].x - half[i] - half[i + 1], size: 0.7 };
  return spots;
}

/** Call `frame` with the seconds since the last one, every animation frame. Returns a stop function. */
export function onFrames(frame: (dt: number) => void): () => void {
  let last: number | null = null;
  const run = (t: number) => {
    frame(last === null ? 0 : (t - last) / 1000);
    last = t;
    raf = requestAnimationFrame(run);
  };
  let raf = requestAnimationFrame(run);
  return () => cancelAnimationFrame(raf);
}

/**
 * Font size (px) of the current note in a lane `width` px wide. Every lane uses
 * this one rule, so the queue looks the same on every page: sized so six notes
 * span the lane, within limits for very narrow and very wide windows.
 */
export function laneRootPx(width: number): number {
  return Math.min(160, Math.max(52, width / 7));
}
