<script lang="ts">
  // The chord to play now, with its tones, and the ones after it: a lane that slides
  // to the left as they are played (lib/lane.ts), like the other drills'. The chord
  // names differ in width, so each takes the room it needs.
  import { ai } from '../../../shared/ai';
  import { spellInterval } from '../../../shared/theory';
  import type { QueueItem } from '../lib/drill';
  import { LaneScroll, laneRootPx, onFrames } from '../lib/lane';

  let {
    queue,
    toneIdx,
    missed,
  }: {
    queue: QueueItem[];
    /** Which tone of the current chord is asked. */
    toneIdx: number;
    /** That tone has been missed: show which note it is. */
    missed: boolean;
  } = $props();

  /** Sizes in the current chord's root letters: its tones, the space after a chord, the chords after it. */
  const TONES = 0.32;
  const GAP = 0.6;
  const LATER = 0.6;
  /** Roboto Mono: every letter is this wide, in its own size. */
  const LETTER = 0.6;

  const lane = new LaneScroll<QueueItem>((item) => item.id, 1.2);
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let width = $state(0);
  /** Smaller than the note lane's: the chart below has to fit on screen too. */
  let rootPx = $derived(laneRootPx(width) * 0.6);
  let tiles: { item: QueueItem; x: number; scale: number; opacity: number }[] = $state([]);
  let current = $derived(queue[0]);
  let head = $derived(current?.id ?? Infinity);

  $effect(() => {
    if (queue.length) lane.follow(queue, queue[0].id, performance.now() / 1000);
  });

  $effect(() => {
    void rootPx;
    lane.redraw();
  });

  $effect(() => onFrames(render));

  const smoothstep = (x: number) => {
    const t = Math.min(1, Math.max(0, x));
    return t * t * (3 - 2 * t);
  };

  /** Size of a chord `u` places after the current one. */
  const sizeAt = (u: number) => (u < 0 ? 1 - 0.3 * smoothstep(-u / 0.8) : 1 - (1 - LATER) * smoothstep(u));

  /** Width of a chord with its tones, at full size, in root letters. */
  function widthOf({ root, tones, chord }: QueueItem): number {
    const rest = Math.max((chord?.quality.length ?? 0) * 0.42, chord?.bass ? (chord.bass.length + 1) * 0.36 : 0);
    const name = (root.length + rest) * LETTER;
    return Math.max(name, TONES * LETTER * (tones.join('').length + tones.length - 1));
  }

  function render(dt: number) {
    const items = lane.step(dt, reduceMotion.matches);
    if (!items) return;
    const { pos } = lane.motion;
    const room = items.map((it) => (widthOf(it) + GAP) * sizeAt(it.id - pos) * rootPx);
    // The chord the lane is leaving has slid out by the part of it that is past.
    const at = Math.max(0, items.findIndex((it) => it.id === Math.floor(pos)));
    const x: number[] = [];
    x[at] = -(pos - items[at].id) * room[at];
    for (let i = at + 1; i < items.length; i++) x[i] = x[i - 1] + room[i - 1];
    for (let i = at - 1; i >= 0; i--) x[i] = x[i + 1] - room[i];
    tiles = items.map((item, i) => {
      const u = item.id - pos;
      return { item, x: x[i], scale: sizeAt(u), opacity: u < 0 ? Math.max(0, 1 + u / 0.6) : Math.max(0.35, 1 - 0.12 * u) };
    });
  }
</script>

<div class="lane" bind:clientWidth={width} style:--root={`${rootPx}px`} style:--tones={TONES}>
  {#each tiles as t (t.item.id)}
    {@const now = t.item.id === head}
    <div
      class="item"
      class:current={now}
      class:done={t.item.id < head}
      style:transform={`translate3d(${t.x.toFixed(2)}px, 0, 0) scale(${t.scale.toFixed(4)})`}
      style:opacity={t.opacity.toFixed(3)}
    >
      <div class="name">
        <span class="root">{t.item.root}</span><span class="rest"
          ><span class="quality">{t.item.chord?.quality}</span>{#if t.item.chord?.bass}<span class="bass">/{t.item.chord.bass}</span>{/if}</span
        >
      </div>
      <div class="tones">
        {#each t.item.tones as tone, i}
          <span class="tone" class:hit={now && i < toneIdx} class:now={now && i === toneIdx}
            >{tone}{#if now && missed && i === toneIdx}<b class="answer">{spellInterval(t.item.root, tone)}</b>{/if}</span
          >
        {/each}
      </div>
    </div>
  {/each}
  {#if current}
    <p class="sr" aria-live="polite">{ai(`Play ${current.root}${current.chord?.quality ?? ''}, ${current.tones[toneIdx]}`)}</p>
  {/if}
</div>

<style>
  /* As tall as a chord, its tones and the answer under them. */
  .lane {
    position: relative;
    height: calc(var(--root) * 1.85);
    overflow: hidden;
    -webkit-mask-image: linear-gradient(to right, #000 88%, transparent);
    mask-image: linear-gradient(to right, #000 88%, transparent);
  }
  .item {
    position: absolute;
    left: 0;
    bottom: calc(var(--root) * 0.36);
    transform-origin: 0 100%;
    will-change: transform, opacity;
    white-space: nowrap;
    color: var(--ink-2);
  }
  .current {
    color: var(--ink);
  }
  .done {
    color: var(--good-ink);
  }
  .name {
    display: flex;
    font-size: var(--root);
    font-weight: 700;
    line-height: 1;
  }
  /* As tall as the root's capital: the quality level with its top, the bass note with its foot. */
  .rest {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 0.13em 0 0.12em 0.03em;
  }
  .quality {
    font-size: 0.42em;
    line-height: 1;
  }
  .bass {
    font-size: 0.36em;
    line-height: 1;
  }
  .tones {
    display: flex;
    gap: 0.6em;
    font-size: calc(var(--root) * var(--tones));
    font-weight: 700;
    line-height: 1.35;
  }
  .tone {
    position: relative;
    border-bottom: 3px solid transparent;
  }
  .hit {
    color: var(--ink-3);
    text-decoration: line-through;
  }
  .now {
    color: var(--accent-ink);
    border-color: var(--caret-color);
  }
  .answer {
    position: absolute;
    top: calc(100% + 3px);
    left: 50%;
    transform: translateX(-50%);
    font-size: 0.85em;
    line-height: 1.1;
    color: var(--ink);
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
