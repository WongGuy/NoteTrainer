// The Stats page's heatmaps, on opening, run quickly through the range, day by
// day or session by session, up to now.

/** This long per day or session, and at most this long in all. */
const STEP_MS = 220;
const REPLAY_MS = 1800;

export class Replay {
  /** How far it has got: a place among the days or sessions, 0 the first. */
  at = $state(0);
  running = $state(false);
  #frame = 0;

  /** Run through `count` days or sessions, or go straight to the last if there is nothing to run through. */
  start(count: number) {
    cancelAnimationFrame(this.#frame);
    this.running = count > 1 && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.at = this.running ? 0 : Math.max(0, count - 1);
    if (!this.running) return;
    const ms = Math.min(REPLAY_MS, STEP_MS * count);
    let start: number | undefined;
    const tick = (now: number) => {
      start ??= now;
      const p = (now - start) / ms;
      this.at = Math.min(count - 1, Math.max(0, Math.floor(p * count)));
      if (p < 1) this.#frame = requestAnimationFrame(tick);
      else this.running = false;
    };
    this.#frame = requestAnimationFrame(tick);
  }

  stop() {
    cancelAnimationFrame(this.#frame);
    this.running = false;
  }
}
