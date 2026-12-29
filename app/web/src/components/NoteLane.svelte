<script lang="ts">
  // The notes to play, on a horizontal lane that scrolls toward a hit spot on the
  // left. The current note sits on the spot, big; the next ones queue to its right,
  // smaller and dimmer the further off they are. Answering slides the lane over
  // instead of redrawing it, and a quick player keeps it cruising at their pace
  // (see lib/lane.ts), so the eyes can stay on what comes next.
  import type { QueueItem } from '../lib/drill';
  import { spellInterval } from '../../../shared/theory';
  import { LaneScroll, laneRootPx, onFrames } from '../lib/lane';

  let {
    queue,
    toneIdx,
    missed = false,
  }: {
    queue: QueueItem[];
    /** Which tone of the current note is asked (chord tones). */
    toneIdx: number;
    /** The tone asked has been missed: show which note it is (charts). */
    missed?: boolean;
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

  // Played notes stay until they have slid off to the left.
  const lane = new LaneScroll<QueueItem>((item) => item.id, 1.2);
  /** Long qualities (maj7#11) shrink to the width of a five-letter one. */
  const qualityFit = (q: string) => Math.min(1, 5 / Math.max(1, q.length));
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let width = $state(0);
  /** The current note's font size, in px: from the lane's width, the same rule on every page. */
  let rootPx = $derived(laneRootPx(width));
  let tiles: Tile[] = $state([]);

  // Where the hit spot sits, and the spacing (px per unit of offsetAt): enough
  // that two-letter names like Db and Eb never touch. With laneRootPx, the
  // VISIBLE notes then span the lane.
  // A chart's chords have the rest of their name after the root, so they sit
  // further apart and fewer fit.
  let hasChords = $derived(queue.some((q) => q.chord));
  let hitX = $derived(rootPx * (hasChords ? 1.25 : 0.82));
  let spacing = $derived(rootPx * (hasChords ? 2.35 : 1.42));
  let hasTones = $derived(queue.some((q) => q.tones.length > 1 || q.tones[0] !== '1'));
  let current = $derived(queue[0]);
  // Which note is current, and which are played, come straight from the queue,
  // not from the tiles: those are only rebuilt on the next frame, and until then
  // the old note would still be marked current, with the new tone index.
  let head = $derived(current?.id ?? Infinity);

  $effect(() => {
    if (queue.length) lane.follow(queue, queue[0].id, performance.now() / 1000);
  });

  $effect(() => {
    void hitX;
    void spacing;
    lane.redraw();
  });

  $effect(() => onFrames(render));

  function render(dt: number) {
    const items = lane.step(dt, reduceMotion.matches);
    if (!items) return;
    const { pos, head } = lane.motion;
    tiles = items.map((item) => {
      const u = item.id - pos; // notes from the hit spot
      const opacity = item.id < head && u < 0 ? Math.min(1, Math.max(0, 1 + u / 0.8)) : opacityAt(u);
      return { item, x: hitX + spacing * offsetAt(u), scale: sizeAt(u), opacity, mix: mixAt(u) };
    });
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
        <div class="root">
          {t.item.root}{#if t.item.chord}{@const { quality, bass } = t.item.chord}<span class="rest" style:--fit={qualityFit(quality)}
              ><span class="quality">{quality}</span>{#if bass}<span class="bass">/{bass}</span>{/if}</span
            >{/if}
        </div>
        {#if hasTones}
          <div class="tones">
            {#each t.item.tones as tone, ti}
              <span
                class:hit={t.item.id < head || (t.item.id === head && ti < toneIdx)}
                class:now={t.item.id === head && ti === toneIdx}
                >{tone}{#if missed && t.item.chord && t.item.id === head && ti === toneIdx}<b class="answer"
                    >{spellInterval(t.item.root, tone)}</b
                  >{/if}</span
              >
            {/each}
          </div>
        {/if}
      </div>
    {/each}
  </div>
  {#if current}
    <p class="sr" aria-live="polite">
      Play {current.root}{current.chord?.quality ?? ''}{hasTones ? `, ${current.tones[toneIdx] ?? ''}` : ''}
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
  /* The rest of a chord's name: its quality raised beside the root, its bass note under that. */
  .rest {
    display: inline-flex;
    flex-direction: column;
    justify-content: space-between;
    align-items: flex-start;
    /* As tall as the root's capital, less the line's own space above and below it. */
    height: 1em;
    padding: 0.13em 0 0.12em 0.05em;
    vertical-align: top;
    letter-spacing: -0.02em;
  }
  .quality {
    font-size: calc(0.36em * var(--fit));
    line-height: 1;
  }
  .bass {
    font-size: 0.32em;
    line-height: 1;
  }
  .tones .answer {
    margin-left: 0.35em;
    color: var(--ink);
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
