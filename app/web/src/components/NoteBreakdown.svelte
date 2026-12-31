<script lang="ts">
  // A round's speed for each note asked, a bar each, with its accuracy under it.
  // The same size as the round's speed chart (RoundResults), which it takes the place of.
  import { ai } from '../../../shared/ai';
  import type { RoundSummary } from '../../../shared/fretboard';
  import { ROOTS } from '../../../shared/theory';
  import { niceCeil } from '../lib/axis';
  import { statsByName } from '../lib/breakdown';

  let { history }: { history: RoundSummary['history'] } = $props();

  const W = 860;
  const H = 232;
  const LEFT = 54;
  const RIGHT = 12;
  const TOP = 22;
  const BASE = 180;
  const NAME_Y = BASE + 20;
  const ACC_Y = BASE + 42;

  let bars = $derived(statsByName(history, ROOTS));
  let max = $derived(niceCeil(Math.max(10, ...bars.map((b) => b.perMinute ?? 0))));
  let step = $derived((W - LEFT - RIGHT) / Math.max(1, bars.length));
  let barW = $derived(Math.min(36, step * 0.6));
  const x = (i: number) => LEFT + (i + 0.5) * step;
  const y = (v: number) => TOP + (1 - v / max) * (BASE - TOP);
  /** A bar standing on the base line, its top corners rounded. */
  function bar(i: number, v: number): string {
    const r = Math.min(4, BASE - y(v));
    const l = x(i) - barW / 2;
    return `M${l},${BASE}V${y(v) + r}q0,${-r} ${r},${-r}h${barW - 2 * r}q${r},0 ${r},${r}V${BASE}Z`;
  }

  let hover = $state<number | null>(null);
</script>

<div class="chart">
  <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ai('Speed and accuracy per note')} onpointerleave={() => (hover = null)}>
    <text class="axis" transform={`translate(12 ${(TOP + BASE) / 2}) rotate(-90)`} text-anchor="middle">{ai('notes per minute')}</text>
    <text class="axis" x={LEFT - 8} y={ACC_Y} text-anchor="end">{ai('acc')}</text>
    {#each [0.25, 0.5, 0.75, 1] as f}
      <line class="grid" x1={LEFT} x2={W - RIGHT} y1={y(f * max)} y2={y(f * max)} />
    {/each}
    {#each bars as b, i}
      {#if b.perMinute != null}<path class="bar" class:dim={hover != null && hover !== i} d={bar(i, b.perMinute)} />{/if}
      <text class="value" x={x(i)} y={y(b.perMinute ?? 0) - 6} text-anchor="middle">{b.perMinute ?? '–'}</text>
      <text class="name" x={x(i)} y={NAME_Y} text-anchor="middle">{b.name}</text>
      <text class="value" x={x(i)} y={ACC_Y} text-anchor="middle">{b.accuracy}%</text>
      <rect class="hit" role="presentation" x={x(i) - step / 2} y="0" width={step} height={H} onpointerenter={() => (hover = i)} />
    {/each}
    <line class="base" x1={LEFT} x2={W - RIGHT} y1={BASE} y2={BASE} />
  </svg>
  {#if hover != null && bars[hover]}
    <div class="tip num" style:left={`${(x(hover) / W) * 100}%`}>{ai(`${bars[hover].clean}/${bars[hover].tries} first try`)}</div>
  {/if}
  <div class="sr">
    <table>
      <thead><tr><th>{ai('note')}</th><th>{ai('notes/min')}</th><th>{ai('acc')}</th></tr></thead>
      <tbody>
        {#each bars as b}<tr><th scope="row">{b.name}</th><td>{b.perMinute ?? '–'}</td><td>{b.accuracy}%</td></tr>{/each}
      </tbody>
    </table>
  </div>
</div>

<style>
  .chart {
    position: relative;
  }
  svg {
    width: 100%;
    height: auto;
    display: block;
  }
  .grid {
    stroke: var(--grid);
    stroke-width: 1;
  }
  .base {
    stroke: var(--axis);
    stroke-width: 1;
  }
  .bar {
    fill: var(--accent);
  }
  .bar.dim {
    opacity: 0.45;
  }
  .hit {
    fill: transparent;
  }
  .axis {
    fill: var(--ink-3);
    font-size: 11px;
  }
  .value {
    fill: var(--ink-2);
    font-size: 12px;
    font-family: var(--mono);
  }
  .name {
    fill: var(--ink);
    font-size: 14px;
    font-family: var(--mono);
  }
  .tip {
    position: absolute;
    bottom: 100%;
    transform: translateX(-50%);
    background: var(--surface-3);
    border-radius: 8px;
    padding: 0.3rem 0.6rem;
    font-size: 0.8rem;
    pointer-events: none;
    white-space: nowrap;
    z-index: 1;
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
</style>
