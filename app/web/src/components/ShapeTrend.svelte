<script lang="ts">
  // One interval shape's rolling speed or accuracy over the range: a point per
  // day or session it was played in, drawn up to the moment the map shows.
  import { ai } from '../../../shared/ai';
  import type { ColorBy, ShapeStep } from '../../../shared/types';
  import { heatValue } from '../lib/heat';

  let {
    points,
    upTo,
    ends,
    colorBy,
    top,
  }: {
    /** The shape's steps, and when in the range each was: 0 (the first day or session) to 1 (the last). */
    points: { x: number; step: ShapeStep }[];
    /** Draw the points up to here, 0..1. */
    upTo: number;
    /** The first and last day in the range (one: they are the same). */
    ends: string[];
    colorBy: ColorBy;
    /** Highest value on the axis: the same for every shape, so they compare. */
    top: number;
  } = $props();

  const W = 300;
  const H = 210;
  const M = { top: 10, right: 10, bottom: 24, left: 40 };
  const fx = (x: number) => M.left + x * (W - M.left - M.right);
  const fy = (v: number) => M.top + (1 - v / top) * (H - M.top - M.bottom);

  let ticks = $derived([0, 1, 2, 3, 4].map((i) => (i * top) / 4));
  let unit = $derived(colorBy === 'accuracy' ? '%' : '');
  let drawn = $derived(
    points.flatMap(({ x, step }) => {
      const v = heatValue(step, colorBy);
      return v == null || x > upTo + 1e-9 ? [] : [{ x: fx(x), y: fy(v), v, step }];
    }),
  );
  let path = $derived(drawn.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(''));

  let pointer = $state<number | null>(null);
  let near = $derived(
    pointer == null ? null : drawn.reduce<(typeof drawn)[number] | null>((a, p) => (a && Math.abs(a.x - pointer!) <= Math.abs(p.x - pointer!) ? a : p), null),
  );
  let mark = $derived(near ?? drawn.at(-1));

  const date = (day: string) => day.split('-').slice(1).map(Number).join('/');
</script>

<div class="chart">
  <svg
    viewBox="0 0 {W} {H}"
    role="img"
    aria-label={colorBy === 'speed' ? ai('Notes per minute over time') : ai('Accuracy over time')}
    onpointermove={(e) => {
      const r = e.currentTarget.getBoundingClientRect();
      pointer = ((e.clientX - r.left) / r.width) * W;
    }}
    onpointerleave={() => (pointer = null)}
  >
    {#each ticks as t}
      <line x1={M.left} x2={W - M.right} y1={fy(t)} y2={fy(t)} class="grid" />
      <text x={M.left - 8} y={fy(t) + 4} text-anchor="end">{t}{unit}</text>
    {/each}
    {#each ends as day, i}
      <text x={fx(ends.length === 1 ? 0.5 : i)} y={H - 6} text-anchor={ends.length === 1 ? 'middle' : i ? 'end' : 'start'}>{date(day)}</text>
    {/each}
    <path d={path} />
    {#if mark}<circle cx={mark.x} cy={mark.y} r="5" />{/if}
  </svg>
  {#if near}
    <div class="tip num" style:left="{(near.x / W) * 100}%" style:top="{(near.y / H) * 100}%">
      <strong>{Math.round(near.v)}{unit}</strong> <span class="muted">{date(near.step.day)}</span>
    </div>
  {/if}
</div>

<style>
  .chart {
    position: relative;
  }
  svg {
    display: block;
    width: 100%;
    height: auto;
  }
  .grid {
    stroke: color-mix(in oklab, var(--faint-color) 30%, var(--bg-color));
  }
  text {
    fill: var(--ink-2);
    font-size: 11px;
  }
  path {
    fill: none;
    stroke: var(--accent);
    stroke-width: 2;
    stroke-linejoin: round;
    stroke-linecap: round;
  }
  circle {
    fill: var(--text-color);
    stroke: var(--bg-color);
    stroke-width: 2;
  }
  .tip {
    position: absolute;
    transform: translate(-50%, calc(-100% - 10px));
    padding: 0.2rem 0.6rem;
    font-size: 0.82rem;
    white-space: nowrap;
    pointer-events: none;
    background: var(--surface-3);
    border: 1px solid var(--border);
    border-radius: 6px;
  }
</style>
