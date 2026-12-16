<script lang="ts">
  // The notes to play, on a horizontal lane that scrolls toward a hit spot on the
  // left. The current note sits on the spot, big; the next ones queue to its right,
  // smaller and dimmer the further off they are. Answering slides the lane over
  // instead of redrawing it, and a quick player keeps it cruising at their pace
  // (see lib/lane.ts), so the eyes can stay on what comes next.
  import type { QueueItem } from '../lib/drill';
  import { LaneMotion, laneRootPx } from '../lib/lane';

  let {
    queue,
    toneIdx,
  }: {
    queue: QueueItem[];
    /** Which tone of the current note is asked (chord tones). */
    toneIdx: number;
  } = $props();

  interface Tile {
    item: QueueItem;
    x: number;
    scale: number;
    opacity: number;
    /** How far the color has gone from text (0) to sub (1). */
    mix: number;
  }

  /** Notes on screen: the current one and the next few. */
  const VISIBLE = 6;

  const smoothstep = (x: number) => {
    const t = Math.min(1, Math.max(0, x));
    return t * t * (3 - 2 * t);
  };

  /** Size of the last note on screen, relative to the current one. */
  const LAST_SIZE = 0.45;
  /** Size lost per note along the queue: a straight line from the current note to the last. */
  const SLOPE = (1 - LAST_SIZE) / (VISIBLE - 1);
  /** Floor for notes still sliding in past the last one. */
  const MIN_SIZE = 0.25;
  const U_MIN = (1 - MIN_SIZE) / SLOPE;

  // Size and brightness follow position only, so they change exactly as smoothly
  // as the scroll. `u` is how many notes from the hit spot.
  /** Size relative to the current note's: falls in a straight line along the queue. */
  function sizeAt(u: number): number {
    if (u < 0) return 1 - 0.3 * smoothstep(-u / 0.8); // played, sliding off
    return Math.max(MIN_SIZE, 1 - SLOPE * u);
  }
  /**
   * Distance from the hit spot in "current-note widths": each note's share of the
   * lane is proportional to its size, so big notes near the front never crowd and
   * small ones at the back don't float apart. (The integral of sizeAt.)
   */
  function offsetAt(u: number): number {
    if (u < 0) return u;
    if (u <= U_MIN) return u - (SLOPE * u * u) / 2;
    return U_MIN - (SLOPE * U_MIN * U_MIN) / 2 + MIN_SIZE * (u - U_MIN);
  }
  /** Opacity of a note still to play, 10% less per note; the lane's right edge fades new ones in. */
  function opacityAt(u: number): number {
    return Math.max(0.3, 1 - 0.1 * Math.max(0, u));
  }
  /** Color of a note still to play: text at the hit spot, blending to sub by the last one shown. */
  function mixAt(u: number): number {
    return Math.min(1, Math.max(0, u / (VISIBLE - 1)));
  }

  const motion = new LaneMotion();
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let width = $state(0);
  /** The current note's font size, in px: from the lane's width, the same rule on every page. */
  let rootPx = $derived(laneRootPx(width));
  let tiles: Tile[] = $state([]);

  // Notes played but still sliding off to the left; the last queue seen.
  let played: QueueItem[] = [];
  let lastQueue: QueueItem[] = [];
  let headId: number | null = null;
  let dirty = true;

  // Where the hit spot sits, and the spacing (px per unit of offsetAt): enough
  // that two-letter names like Db and Eb never touch. With laneRootPx, the
  // VISIBLE notes then span the lane.
  let hitX = $derived(rootPx * 0.82);
  let spacing = $derived(rootPx * 1.42);
  let hasTones = $derived(queue.some((q) => q.tones.length > 1 || q.tones[0] !== '1'));
  let current = $derived(queue[0]);
  // Which note is current, and which are played, come straight from the queue,
  // not from the tiles: those are only rebuilt on the next frame, and until then
  // the old note would still be marked current, with the new tone index.
  let head = $derived(current?.id ?? Infinity);

  // Follow the drill's queue: a step on by a note or two slides; anything else
  // (a new drill, a fresh queue) jumps straight there.
  $effect(() => {
    const q = queue;
    const head = q[0]?.id;
    if (head === undefined) return;
    if (headId === null || head < headId || head - headId > 2) {
      motion.reset(head);
      played = [];
    } else if (head > headId) {
      played.push(...lastQueue.filter((it) => it.id < head && !played.some((p) => p.id === it.id)));
      motion.advance(head, performance.now() / 1000);
    }
    headId = head;
    lastQueue = q;
    dirty = true;
  });

  $effect(() => {
    void hitX;
    void spacing;
    dirty = true;
  });

  $effect(() => {
    let raf = 0;
    let last: number | null = null;
    const frame = (t: number) => {
      const dt = last === null ? 0 : (t - last) / 1000;
      last = t;
      render(dt);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  });

  function render(dt: number) {
    let moving: boolean;
    if (reduceMotion.matches) {
      if (motion.pos !== motion.head) motion.reset(motion.head);
      moving = false;
    } else {
      moving = motion.step(dt);
    }
    played = played.filter((p) => p.id - motion.pos > -1.2);

    const next: Tile[] = [];
    for (const item of [...played, ...lastQueue]) {
      const u = item.id - motion.pos; // notes from the hit spot
      const done = item.id < motion.head;
      const scale = sizeAt(u);
      const opacity = done && u < 0 ? Math.min(1, Math.max(0, 1 + u / 0.8)) : opacityAt(u);
      const x = hitX + spacing * offsetAt(u);
      next.push({ item, x, scale, opacity, mix: mixAt(u) });
    }

    if (moving || dirty) tiles = next;
    dirty = false;
  }
</script>

<div class="lane" class:with-tones={hasTones} bind:clientWidth={width} style:--root={`${rootPx}px`}>
  <div class="track" aria-hidden="true">
    <span class="floor"></span>
    <span class="spot" style:left={`${hitX}px`}></span>
  </div>
  <div class="notes">
    {#each tiles as t (t.item.id)}
      <div
        class="item"
        class:current={t.item.id === head}
        class:done={t.item.id < head}
        style:transform={`translate3d(calc(${t.x.toFixed(2)}px - 50%), 0, 0) scale(${t.scale.toFixed(4)})`}
        style:opacity={t.opacity.toFixed(3)}
        style:--mix={`${(t.mix * 100).toFixed(1)}%`}
      >
        <div class="root">{t.item.root}</div>
        {#if hasTones}
          <div class="tones">
            {#each t.item.tones as tone, ti}
              <span
                class:hit={t.item.id < head || (t.item.id === head && ti < toneIdx)}
                class:now={t.item.id === head && ti === toneIdx}>{tone}</span
              >
            {/each}
          </div>
        {/if}
      </div>
    {/each}
  </div>
  {#if current}
    <p class="sr" aria-live="polite">
      Play {current.root}{hasTones ? `, ${current.tones[toneIdx] ?? ''}` : ''}
    </p>
  {/if}
</div>

<style>
  /* --root (the current note's font size) is set from the lane's width. The lane
     is exactly as tall as the current note needs, so there is no dead space. */
  .lane {
    --tones: max(1rem, calc(var(--root) * 0.19));
    --base: 1.4rem;
    position: relative;
    height: calc(var(--root) + var(--base) + 0.6rem);
    overflow: hidden;
  }
  .lane.with-tones {
    height: calc(var(--root) + var(--tones) * 1.6 + var(--base) + 0.6rem);
  }
  .track {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .floor {
    position: absolute;
    left: 0;
    right: 0;
    bottom: calc(var(--base) * 0.5);
    height: 1px;
    background: linear-gradient(to right, transparent, var(--border) 8%, var(--border) 80%, transparent);
  }
  .spot {
    position: absolute;
    bottom: calc(var(--base) * 0.5 - 1px);
    width: calc(var(--root) * 0.9);
    height: 3px;
    border-radius: 3px;
    transform: translateX(-50%);
    background: var(--caret-color);
    box-shadow: 0 0 18px 2px color-mix(in srgb, var(--caret-color) 45%, transparent);
  }
  .notes {
    position: absolute;
    inset: 0;
    -webkit-mask-image: linear-gradient(to right, transparent, #000 1.5%, #000 90%, transparent);
    mask-image: linear-gradient(to right, transparent, #000 1.5%, #000 90%, transparent);
  }
  .item {
    position: absolute;
    left: 0;
    bottom: var(--base);
    transform-origin: 50% 100%;
    will-change: transform, opacity;
    text-align: center;
    /* --mix follows the note's place in the queue every frame, so no transition here. */
    color: color-mix(in srgb, var(--ink-2) var(--mix, 100%), var(--ink));
    white-space: nowrap;
  }
  .item.done {
    color: var(--good-ink);
    transition: color 0.3s ease;
  }
  .root {
    font-size: var(--root);
    font-weight: 700;
    line-height: 1;
    letter-spacing: -0.04em;
  }
  .tones {
    display: flex;
    justify-content: center;
    gap: 0.6em;
    margin-top: 0.3em;
    font-size: var(--tones);
    font-weight: 600;
  }
  .tones .hit {
    color: var(--ink-3);
    text-decoration: line-through;
  }
  .done .tones .hit {
    color: inherit;
  }
  .tones .now {
    color: var(--accent-ink);
    border-bottom: 3px solid var(--caret-color);
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: 0;
    overflow: hidden;
    clip-path: inset(50%);
  }
</style>
