<script lang="ts">
  // The notes to play, on a horizontal lane that scrolls to the left as they are
  // played. The current one is first and big; the next ones queue to its right,
  // smaller and dimmer the further off they are. Answering slides the lane over
  // instead of redrawing it, and a quick player keeps it cruising at their pace
  // (see lib/lane.ts), so the eyes can stay on what comes next. Every drill with a
  // queue of names uses it: single notes, and a chart's chords with their tones.
  import { spellInterval, asShown } from '../../../shared/theory';
  import type { QueueItem } from '../lib/drill';
  import { LaneScroll, laneRootPx, laneSpots, onFrames } from '../lib/lane';

  let {
    queue,
    toneIdx,
    missed,
    size = 1,
  }: {
    queue: QueueItem[];
    /** Which tone of the current note is asked (a chart's chords). */
    toneIdx: number;
    /** That tone has been missed: show which note it is. Leave out for a lane that never does. */
    missed?: boolean;
    /** Size of the names (not the tones), where the page has less room. */
    size?: number;
  } = $props();

  interface Tile {
    item: QueueItem;
    x: number;
    scale: number;
    opacity: number;
    /** How far the color has gone from text (0) to sub (1). */
    mix: number;
  }

  /** Size a note would have at the lane's right edge, relative to the current one. */
  const EDGE_SIZE = 0.5;
  /** Notes from the current one to the first in the sub color. */
  const DIMMED = 5;

  // Widths, in letters' font size. Roboto Mono: every letter is this wide.
  const LETTER = 0.6;
  /** A note's least room: two-letter names like Db and Eb never touch. */
  const SLOT = 1.42;
  /** Room between chord names, and between rows of tones. */
  const CHORD_GAP = 0.6;
  const TONES_GAP = 0.45;
  /** Room left of the first note. */
  const EDGE = 0.11;

  // Played notes stay until they have slid off to the left.
  const lane = new LaneScroll<QueueItem>((item) => item.id, 1.2);
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const remPx = parseFloat(getComputedStyle(document.documentElement).fontSize);
  let width = $state(0);
  /** The current note's font size, in px: from the lane's width, the same rule on every page. */
  let rootPx = $derived(laneRootPx(width) * size);
  let tonesPx = $derived(Math.max(remPx, laneRootPx(width) * 0.19));
  let tiles: Tile[] = $state([]);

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
    void rootPx;
    void tonesPx;
    lane.redraw();
  });

  $effect(() => onFrames(render));

  /** The room an item takes at full size, in root letters' font size. */
  function slotOf({ root, tones, chord }: QueueItem): number {
    let room = SLOT;
    if (chord) {
      // After the root, the quality over the bass note (their sizes are in the styles).
      const rest = Math.max(asShown(chord.quality).length * 0.42, chord.bass ? (chord.bass.length + 1) * 0.36 : 0);
      room = Math.max(room, (root.length + rest) * LETTER + CHORD_GAP);
    }
    // A letter's width between tones.
    if (hasTones) room = Math.max(room, ((tones.join('').length + tones.length - 1) * LETTER * tonesPx) / rootPx + TONES_GAP);
    return room;
  }

  function render(dt: number) {
    const items = lane.step(dt, reduceMotion.matches);
    if (!items || !width) return;
    const { pos } = lane.motion;
    const slots = items.map(slotOf);
    const at = Math.max(0, items.findIndex((it) => it.id === Math.floor(pos)));
    const f = Math.min(1, Math.max(0, pos - items[at].id));
    // The current note's middle: the lane starts at its left side, whatever its width.
    const first = EDGE + (slots[at] + f * ((slots[at + 1] ?? slots[at]) - slots[at])) / 2;
    const spots = laneSpots(slots, at, f, (1 - EDGE_SIZE) / Math.max(1, width / rootPx - first));
    tiles = items.map((item, i) => {
      const u = item.id - pos; // notes from the current one's place
      return {
        item,
        x: (first + spots[i].x) * rootPx,
        scale: spots[i].size,
        // Played: gone as it slides off. To play: 10% less per note, and the last one fades in.
        opacity: u < 0 ? Math.max(0, 1 + u / 0.8) : Math.max(0.3, 1 - 0.1 * u) * Math.min(1, Math.max(0, queue.length - u)),
        mix: Math.min(1, Math.max(0, u / DIMMED)),
      };
    });
  }
</script>

<div
  class="lane"
  class:with-tones={hasTones}
  class:answers={missed != null}
  bind:clientWidth={width}
  style:--root={`${rootPx}px`}
  style:--tones={`${tonesPx}px`}
>
  {#if !hasTones}
    <div class="track" aria-hidden="true">
      <span class="floor"></span>
      <span class="spot" style:left={`${(EDGE + SLOT / 2) * rootPx}px`}></span>
    </div>
  {/if}
  <div class="notes">
    {#each tiles as t (t.item.id)}
      {@const now = t.item.id === head}
      <div
        class="item"
        class:current={now}
        class:done={t.item.id < head}
        style:transform={`translate3d(calc(${t.x.toFixed(2)}px - 50%), 0, 0) scale(${t.scale.toFixed(4)})`}
        style:opacity={t.opacity.toFixed(3)}
        style:--mix={`${(t.mix * 100).toFixed(1)}%`}
      >
        <div class="name">
          <span class="root">{asShown(t.item.root)}</span>
          {#if t.item.chord}
            <span class="rest">
              <span class="quality">{asShown(t.item.chord.quality)}</span>
              {#if t.item.chord.bass}<span class="bass">/{asShown(t.item.chord.bass)}</span>{/if}
            </span>
          {/if}
        </div>
        {#if hasTones}
          <div class="tones">
            {#each t.item.tones as tone, ti}
              <span class="tone" class:hit={t.item.id < head || (now && ti < toneIdx)} class:now={now && ti === toneIdx}
                >{asShown(tone)}{#if now && missed && ti === toneIdx}<b class="answer">{asShown(spellInterval(t.item.root, tone))}</b>{/if}</span
              >
            {/each}
          </div>
        {/if}
      </div>
    {/each}
  </div>
  {#if current}
    <p class="sr" aria-live="polite">
      Play {asShown(`${current.root}${current.chord?.quality ?? ''}${hasTones ? `, ${current.tones[toneIdx] ?? ''}` : ''}`)}
    </p>
  {/if}
</div>

<style>
  /* --root and --tones (the current note's font sizes) are set from the lane's width.
     The lane is exactly as tall as the current note needs, so there is no dead space. */
  .lane {
    --base: 1.4rem;
    position: relative;
    height: calc(var(--root) + var(--base) + 0.6rem);
    overflow: hidden;
  }
  .lane.with-tones {
    --base: 0.2rem;
    height: calc(var(--root) + var(--tones) * 1.6 + 3px + var(--base) + 0.2rem);
  }
  /* Room for the answer under a tone. */
  .lane.answers {
    --base: calc(var(--tones) * 1.1);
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
  .name {
    display: flex;
    justify-content: center;
    font-size: var(--root);
    font-weight: 700;
    line-height: 1;
  }
  .root {
    letter-spacing: -0.04em;
  }
  /* As tall as the root's capital: the quality level with its top, the bass note with its foot. */
  .rest {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 0.13em 0 0.12em 0.03em;
    text-align: left;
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
    justify-content: center;
    gap: 0.6em;
    margin-top: 0.25em;
    font-size: var(--tones);
    font-weight: 600;
    line-height: 1.35;
  }
  .tone {
    position: relative;
    border-bottom: 3px solid transparent;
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
