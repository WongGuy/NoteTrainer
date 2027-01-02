<script lang="ts">
  // The intervals drill as tab: one line per string, high string on top, scrolling
  // toward a hit line. Each prompt is two notes, joined by a line: the root (its
  // fret or its note, in a circle on its string), then the interval's name on the
  // string to play it on. Every right note moves the staff on by one, with the
  // note lane's motion (lib/lane.ts), so it runs at the player's speed. Learn shows
  // the shapes on the neck instead (IntervalBoard.svelte).
  import { ai } from '../../../shared/ai';
  import { stringNames } from '../../../shared/instruments';
  import { pitchAt } from '../../../shared/fretboard';
  import { fourthsFret } from '../../../shared/intervals';
  import { asShown } from '../../../shared/theory';
  import type { QueueItem } from '../lib/drill';
  import { LaneScroll, onFrames } from '../lib/lane';

  type Place = NonNullable<QueueItem['at']>;
  type Item = QueueItem & { at: Place };

  let {
    tuning,
    queue,
    label,
    leadPlayed,
    missed,
  }: {
    /** Open strings, lowest first. */
    tuning: readonly number[];
    queue: QueueItem[];
    /** What a root's circle says: its fret or its note. */
    label: (item: Item) => string;
    /** The current root has been played: its interval is what to play now. */
    leadPlayed: boolean;
    /** The current interval has been missed: show its answer. */
    missed: boolean;
  } = $props();

  // Geometry, in px.
  const ROW_H = 44;
  const PAD = 12;
  /** Where the strings start, right of their names. */
  const LEFT = 34;
  /** From one note to the next. Even, so a steady player sees a steady scroll. */
  const STEP = 125;
  const ROOT_R = 19;
  const ANSWER_R = 15;
  /** Width of a character of an interval's name. */
  const CHAR_W = 19.2;

  const items = $derived(queue.filter((q): q is Item => !!q.at));
  let current = $derived(items[0]);
  let names = $derived(stringNames(tuning));
  let neckH = $derived(tuning.length * ROW_H);
  /** Middle of a string's row. */
  const sy = (s: number) => PAD + (s - 0.5) * ROW_H;

  let width = $state(0);
  /** The hit line: far enough in that a root just played still shows. */
  let hitX = $derived(Math.min(240, Math.max(LEFT + STEP + ROOT_R + 4, width * 0.2)));

  /** A root's place on the lane, in notes; its interval is the next one. */
  const placeOf = (item: Item) => 2 * item.id;
  // Played prompts stay until they have faded out (see render).
  const lane = new LaneScroll<Item>(placeOf, 2.2);
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let tiles: { item: Item; x: number; opacity: number; far: number }[] = $state([]);

  $effect(() => {
    if (current) lane.follow(items, placeOf(current) + (leadPlayed ? 1 : 0), performance.now() / 1000);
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
    // The first of them is drawn last: its answer goes over what follows.
    tiles = shown
      .map((item) => {
        const u = placeOf(item) - lane.motion.pos;
        const x = hitX + u * STEP;
        // Fades in at the right edge, and out as its interval leaves the hit line.
        return { item, x, opacity: Math.min(clamp((width - x) / STEP), clamp(1 + (u + 1) / 1.2)), far: 6 * Math.max(0, u) };
      })
      .filter((t) => t.opacity > 0)
      .reverse();
  }

  let spoken = $derived.by(() => {
    if (!current) return '';
    const { from, answer } = current.at;
    const root = ai(`play ${label(current)} on ${names[from.string - 1]} string`);
    const string = names[answer.string - 1];
    return missed
      ? ai(`${root}, then ${asShown(current.tones[0])} on ${string} string, fret ${answer.fret}`)
      : ai(`${root}, then ${asShown(current.tones[0])} on ${string} string`);
  });
</script>

<div class="tab" bind:clientWidth={width}>
  <svg
    {width}
    height={neckH + 2 * PAD}
    aria-hidden="true"
    data-root={current && `${current.at.from.string}:${current.at.from.fret}`}
    data-target={current?.at.answer.string}
  >
    <rect x={LEFT} y={PAD} width={Math.max(0, width - LEFT)} height={neckH} class="neck" />
    {#each names as name, i}
      <line x1={LEFT} x2={width} y1={sy(i + 1)} y2={sy(i + 1)} class="string" stroke-width={0.9 + (64 - pitchAt(i + 1, 0, tuning)) * 0.0625} />
      <text x={LEFT / 2} y={sy(i + 1) + 4.5} class="sname">{name}</text>
    {/each}
    <line x1={hitX} x2={hitX} y1="0" y2={neckH + 2 * PAD} class="hit" />
    <!-- Played prompts go under the neck's left edge, not over the string names. -->
    <clipPath id="tab-neck"><rect x={LEFT} width={Math.max(0, width - LEFT)} height={neckH + 2 * PAD} /></clipPath>
    <g clip-path="url(#tab-neck)">
      {#each tiles as { item, x, opacity, far } (item.id)}
        {@const { from, answer } = item.at}
        {@const now = item.id === current?.id}
        {@const name = asShown(item.tones[0])}
        {@const half = (name.length * CHAR_W) / 2}
        {@const fourths = fourthsFret(item.at)}
        <g
          class="prompt"
          class:current={now}
          class:done={!current || item.id < current.id}
          class:due={now && !leadPlayed}
          class:answering={now && leadPlayed}
          transform={`translate(${x.toFixed(2)} 0)`}
          opacity={opacity.toFixed(3)}
          style:--far={`${far.toFixed(1)}%`}
        >
          <line x1="0" x2={STEP} y1={sy(from.string)} y2={sy(answer.string)} class="link" />
          <circle cy={sy(from.string)} r={ROOT_R} class="root" />
          <text y={sy(from.string) + 6.5} class="root-label">{label(item)}</text>
          <rect x={STEP - half - 8} y={sy(answer.string) - 20} width={2 * half + 16} height="40" class="gap" />
          <text x={STEP} y={sy(answer.string) + 11.5} class="interval">{name}</text>
          {#if now && missed}
            {@const ax = STEP + half + 8 + ANSWER_R}
            <circle cx={ax} cy={sy(answer.string)} r={ANSWER_R} class="answer" data-fret={answer.fret} />
            <text x={ax} y={sy(answer.string) + 5} class="answer-label">{answer.fret}</text>
            {#if fourths !== answer.fret && fourths >= 0}
              <circle cx={ax + 2 * ANSWER_R + 4} cy={sy(answer.string)} r={ANSWER_R - 1} class="fourths" data-fret={fourths} />
              <text x={ax + 2 * ANSWER_R + 4} y={sy(answer.string) + 5} class="fourths-label">{fourths}</text>
            {/if}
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
  .link {
    stroke: var(--faint-color);
    stroke-width: 2;
  }
  /* Later prompts are mixed into the neck, not see-through: the strings must not
     cross them. --far follows the scroll every frame, so no transition here. */
  .prompt {
    --ink-now: color-mix(in srgb, var(--surface-2) var(--far), var(--text-color));
  }
  .root,
  .answer {
    fill: var(--ink-now);
  }
  .interval {
    fill: var(--ink-now);
    font-size: 32px;
  }
  .root-label {
    fill: var(--bg-color);
    font-size: 18px;
  }
  .answer-label {
    fill: var(--bg-color);
    font-size: 15px;
  }
  .fourths {
    fill: var(--surface-2);
    stroke: var(--ink-now);
    stroke-width: 3;
    stroke-linecap: round;
    stroke-dasharray: 0.1 6.4;
  }
  .fourths-label {
    fill: var(--ink-now);
    font-size: 13px;
  }
  /* Green is what to play now: the root, then the interval. */
  .due .root,
  .answering .interval,
  .answering .answer,
  .answering .fourths-label {
    fill: var(--main-color);
  }
  .answering .fourths {
    stroke: var(--main-color);
  }
  .done .root,
  .done .interval,
  .done .answer {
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
