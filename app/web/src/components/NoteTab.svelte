<script lang="ts">
  // The All box's notes as tab: one line per string, high string on top, each
  // note's name on the string to play it on. Every right note moves the staff on
  // by one, with the note lane's motion (lib/lane.ts), so it runs at the player's
  // speed. The intervals' staff (IntervalTab.svelte) has the same look.
  import { ai } from '../../../shared/ai';
  import { stringNames } from '../../../shared/instruments';
  import { pitchAt, type Cell } from '../../../shared/fretboard';
  import { asShown } from '../../../shared/theory';
  import type { QueueItem } from '../lib/drill';
  import { LaneScroll, onFrames } from '../lib/lane';

  type Item = QueueItem & { square: Cell };

  let {
    tuning,
    queue,
    missed,
  }: {
    /** Open strings, lowest first. */
    tuning: readonly number[];
    queue: QueueItem[];
    /** The current note has been missed: show its fret. */
    missed: boolean;
  } = $props();

  // Geometry, in px.
  const ROW_H = 44;
  const PAD = 12;
  /** Where the strings start, right of their names. */
  const LEFT = 34;
  /** From one note to the next. Even, so a steady player sees a steady scroll. */
  const STEP = 125;
  const ANSWER_R = 15;
  /** Width of a character of a note's name. */
  const CHAR_W = 21.6;

  const items = $derived(queue.filter((q): q is Item => !!q.square));
  let current = $derived(items[0]);
  let names = $derived(stringNames(tuning));
  let neckH = $derived(tuning.length * ROW_H);
  /** Middle of a string's row. */
  const sy = (s: number) => PAD + (s - 0.5) * ROW_H;

  let width = $state(0);
  /** The hit line: far enough in that the note just played still shows. */
  let hitX = $derived(Math.min(240, Math.max(LEFT + 60, width * 0.2)));

  // Played notes stay until they have faded out (see render).
  const lane = new LaneScroll<Item>((item) => item.id, 1.2);
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let tiles: { item: Item; x: number; opacity: number; far: number }[] = $state([]);

  $effect(() => {
    if (current) lane.follow(items, current.id, performance.now() / 1000);
  });

  $effect(() => {
    void hitX;
    void width;
    lane.redraw();
  });

  $effect(() => onFrames(render));

  const clamp = (x: number) => Math.min(1, Math.max(0, x));

  function render(dt: number) {
    const shown = lane.step(dt, reduceMotion.matches);
    if (!shown) return;
    tiles = shown
      .map((item) => {
        const u = item.id - lane.motion.pos;
        const x = hitX + u * STEP;
        // Fades in at the right edge, and out past the hit line.
        return { item, x, opacity: Math.min(clamp((width - x) / STEP), clamp(1 + u / 1.2)), far: 10 * Math.max(0, u) };
      })
      .filter((t) => t.opacity > 0);
  }

  let spoken = $derived.by(() => {
    if (!current) return '';
    const string = names[current.square.string - 1];
    return missed
      ? ai(`${asShown(current.root)} on ${string} string, fret ${current.square.fret}`)
      : ai(`${asShown(current.root)} on ${string} string`);
  });
</script>

<div class="tab" bind:clientWidth={width}>
  <svg
    {width}
    height={neckH + 2 * PAD}
    aria-hidden="true"
    data-note={current?.root}
    data-square={current && `${current.square.string}:${current.square.fret}`}
  >
    <rect x={LEFT} y={PAD} width={Math.max(0, width - LEFT)} height={neckH} class="neck" />
    {#each names as name, i}
      <line x1={LEFT} x2={width} y1={sy(i + 1)} y2={sy(i + 1)} class="string" stroke-width={0.9 + (64 - pitchAt(i + 1, 0, tuning)) * 0.0625} />
      <text x={LEFT / 2} y={sy(i + 1) + 4.5} class="sname">{name}</text>
    {/each}
    <line x1={hitX} x2={hitX} y1="0" y2={neckH + 2 * PAD} class="hit" />
    <!-- Played notes go under the neck's left edge, not over the string names. -->
    <clipPath id="note-tab-neck"><rect x={LEFT} width={Math.max(0, width - LEFT)} height={neckH + 2 * PAD} /></clipPath>
    <g clip-path="url(#note-tab-neck)">
      {#each tiles as { item, x, opacity, far } (item.id)}
        {@const now = item.id === current?.id}
        {@const half = (item.root.length * CHAR_W) / 2}
        {@const y = sy(item.square.string)}
        <g
          class="note"
          class:current={now}
          class:done={!current || item.id < current.id}
          transform={`translate(${x.toFixed(2)} 0)`}
          opacity={opacity.toFixed(3)}
          style:--far={`${far.toFixed(1)}%`}
        >
          <rect x={-half - 6} y={y - 20} width={2 * half + 12} height="40" class="gap" />
          <text y={y + 13} class="name">{asShown(item.root)}</text>
          {#if now && missed}
            {@const ax = half + 8 + ANSWER_R}
            <circle cx={ax} cy={y} r={ANSWER_R} class="answer" data-fret={item.square.fret} />
            <text x={ax} y={y + 5} class="answer-label">{item.square.fret}</text>
          {/if}
        </g>
      {/each}
    </g>
  </svg>
  <p class="sr" aria-live="polite">{spoken}</p>
</div>

<style>
  .tab {
    position: relative;
    overflow: hidden;
  }
  svg {
    display: block;
  }
  text {
    font-weight: 700;
    text-anchor: middle;
  }
  .neck,
  .gap {
    fill: var(--surface-2);
  }
  .string {
    stroke: var(--faint-color);
  }
  .sname {
    fill: var(--ink-3);
    font-size: 13px;
  }
  .hit {
    stroke: var(--main-color);
    stroke-width: 3;
  }
  /* Later notes are mixed into the neck, not see-through: the strings must not
     cross them. --far follows the scroll every frame, so no transition here. */
  .name {
    fill: color-mix(in srgb, var(--surface-2) var(--far), var(--text-color));
    font-size: 36px;
  }
  .answer-label {
    fill: var(--bg-color);
    font-size: 15px;
  }
  .current .name,
  .current .answer {
    fill: var(--main-color);
  }
  .done .name {
    fill: var(--good-ink);
    transition: fill 0.3s ease;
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
