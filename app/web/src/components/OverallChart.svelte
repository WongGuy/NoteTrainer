<script lang="ts">
  // All boxes of a size as one line: the mean of their speeds after each session
  // (or day), a box counting as 0 until it is first played, shaded over the middle
  // half of their squares. A dot per session (or day) shows the speed in just that one.
  import { ai } from '../../../shared/ai';
  import type { FretTally, TallyBy } from '../../../shared/types';
  import { boxName, overallTrend, type OverallPoint } from '../lib/fretTrend';
  import { H, W, scales, trendSlots } from '../lib/trendPlot';
  import TrendAxes from './TrendAxes.svelte';

  let { tallies, before, by }: { tallies: FretTally[]; before: FretTally[]; by: TallyBy } = $props();

  let slots = $derived(trendSlots(tallies.filter((d) => d.box)));
  /** A point per slot, in the same order. */
  let points = $derived(overallTrend(tallies, before, by === 'session'));
  let scale = $derived(scales(slots.length, Math.max(0, ...points.flatMap((p) => [p.v, p.hi, p.played ?? 0]))));
  let last = $derived(points.length - 1);

  let over = $state<number | null>(null);
  // Fewer sessions can load under a pointer at rest.
  let hovered = $derived(over != null && over < points.length ? over : null);
  let tip = $derived<OverallPoint | null>(hovered == null ? null : points[hovered]);

  function onMove(e: PointerEvent) {
    const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const place = (px - scale.edge(0)) / (scale.edge(1) - scale.edge(0));
    over = place < 0 || place >= points.length ? null : Math.floor(place);
  }

  let chartW = $state(0);
  let tipW = $state(0);
  let tipLeft = $derived(
    hovered == null ? 0 : Math.min(Math.max((scale.x(hovered) / W) * chartW, tipW / 2), Math.max(tipW / 2, chartW - tipW / 2)),
  );
</script>

{#if points.length}
  <div class="chart" bind:clientWidth={chartW}>
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={by === 'session' ? ai('Notes per minute overall, per session') : ai('Notes per minute overall, per day')}
      onpointermove={onMove}
      onpointerleave={() => (over = null)}
    >
      <TrendAxes {slots} {scale} />
      {#if points.length > 1}<path class="band" d={scale.band(points.map((p, t) => ({ t, lo: p.lo, hi: p.hi })))} />{/if}
      {#each points as p, i}
        {#if p.played != null}
          <circle class="session-dot" class:on={i === hovered} cx={scale.x(i)} cy={scale.y(p.played)} r={i === hovered ? 4 : 2.2} />
        {/if}
      {/each}
      {#if points.length > 1}<path class="overall" d={scale.path(points.map((p, t) => ({ t, v: p.v })))} />{/if}
      <circle class="overall-dot" cx={scale.x(hovered ?? last)} cy={scale.y(points[hovered ?? last].v)} r="3.5" />
      <text class="end" x={scale.x(last) + 8} y={scale.y(points[last].v) + 4}>{Math.round(points[last].v)}</text>
    </svg>
    {#if tip}
      <div class="tip" style:left="{tipLeft}px" bind:clientWidth={tipW}>
        <strong class="num">{ai(`Overall ${Math.round(tip.v)}`)}</strong>
        {#if tip.box}<span>{boxName(tip.box)}</span>{/if}
        {#if tip.played != null}<span class="num">{ai(`${Math.round(tip.played)} notes/min`)}</span>{/if}
        <span class="num">{ai(`${tip.n} ${tip.n === 1 ? 'try' : 'tries'}`)}</span>
        <span class="muted num">{tip.when}</span>
      </div>
    {/if}
  </div>
{/if}

<style>
  /* The top strip holds the tip, so it never covers the line. */
  .chart {
    position: relative;
    padding-top: 1.9rem;
  }
  svg {
    width: 100%;
    height: auto;
    display: block;
    touch-action: none;
  }
  .session-dot {
    fill: color-mix(in oklab, var(--sub-color) 45%, var(--bg-color));
  }
  .session-dot.on {
    fill: var(--text-color);
  }
  .band {
    fill: var(--accent);
    fill-opacity: 0.16;
  }
  .overall {
    fill: none;
    stroke: var(--accent);
    stroke-width: 2.5;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
  }
  .overall-dot {
    fill: var(--accent);
    stroke: var(--bg-color);
    stroke-width: 1.5;
  }
  .end {
    fill: var(--text-color);
    font-size: 11px;
  }
  .tip {
    position: absolute;
    /* Grows upward where it has to wrap (a narrow screen). */
    top: 1.7rem;
    transform: translate(-50%, -100%);
    background: var(--surface-3);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 0.2rem 0.6rem;
    display: flex;
    align-items: baseline;
    gap: 0.6rem;
    font-size: 0.8rem;
    pointer-events: none;
    width: max-content;
    max-width: 100%;
    flex-wrap: wrap;
  }
</style>
