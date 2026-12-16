<script lang="ts">
  import { ai } from '../../../shared/ai';
  import type { StatsDay } from '../../../shared/types';

  /** Median response time per day: one series, crosshair + tooltip, table view. */
  let { days }: { days: StatsDay[] } = $props();

  const W = 720;
  const H = 220;
  const M = { top: 16, right: 16, bottom: 30, left: 44 };

  let points = $derived(days.filter((d) => d.medianMs != null));
  let maxY = $derived(Math.max(1, ...points.map((d) => d.medianMs! / 1000)));
  let niceMax = $derived(niceCeil(maxY));
  let ticks = $derived([0, niceMax / 4, niceMax / 2, (3 * niceMax) / 4, niceMax]);

  function niceCeil(v: number): number {
    const p = 10 ** Math.floor(Math.log10(v));
    for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
    return 10 * p;
  }

  const x = (i: number) =>
    M.left + (points.length <= 1 ? (W - M.left - M.right) / 2 : (i * (W - M.left - M.right)) / (points.length - 1));
  const y = (s: number) => M.top + (1 - s / niceMax) * (H - M.top - M.bottom);

  let path = $derived(points.map((d, i) => `${i ? 'L' : 'M'}${x(i)},${y(d.medianMs! / 1000)}`).join(' '));
  let hover = $state<number | null>(null);
  let showTable = $state(false);

  function onMove(e: PointerEvent) {
    const svg = e.currentTarget as SVGSVGElement;
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    let best = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    hover = points.length ? best : null;
  }

  const label = (day: string) => {
    const [, m, d] = day.split('-');
    return `${Number(m)}/${Number(d)}`;
  };
  const labelEvery = $derived(Math.max(1, Math.ceil(points.length / 8)));
</script>

{#if points.length === 0}
  <p class="muted">{ai('No timed answers in this range yet.')}</p>
{:else}
  <div class="chart">
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={ai('Median answer time per day, in seconds')}
      onpointermove={onMove}
      onpointerleave={() => (hover = null)}
    >
      {#each ticks as t}
        <line class="grid" x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} />
        <text class="axis" x={M.left - 8} y={y(t) + 4} text-anchor="end">{t.toFixed(t < 1 ? 2 : 1)}</text>
      {/each}
      <line class="base" x1={M.left} x2={W - M.right} y1={y(0)} y2={y(0)} />
      {#each points as d, i}
        {#if i % labelEvery === 0 || i === points.length - 1}
          <text class="axis" x={x(i)} y={H - 10} text-anchor="middle">{label(d.day)}</text>
        {/if}
      {/each}
      {#if hover != null}
        <line class="cross" x1={x(hover)} x2={x(hover)} y1={M.top} y2={y(0)} />
      {/if}
      <path class="line" d={path} />
      {#each points as d, i}
        <circle class="dot" class:active={hover === i} cx={x(i)} cy={y(d.medianMs! / 1000)} r={hover === i ? 5 : 4} />
      {/each}
    </svg>
    {#if hover != null}
      {@const d = points[hover]}
      <div class="tip" style:left={`${(x(hover) / W) * 100}%`}>
        <strong class="num">{(d.medianMs! / 1000).toFixed(2)} s</strong>
        <span class="muted">{ai(`median · ${d.day}`)}</span>
        <span class="muted num"
          >{ai(`${d.n} answers · ${d.accuracy == null ? '–' : Math.round(d.accuracy * 100)}% accurate`)}</span
        >
      </div>
    {/if}
  </div>
  <button class="ghost small" onclick={() => (showTable = !showTable)}>{showTable ? ai('Hide table') : ai('Show table')}</button>
  {#if showTable}
    <table>
      <thead
        ><tr><th>{ai('Day')}</th><th>{ai('Answers')}</th><th>{ai('Median s')}</th><th>{ai('Accuracy')}</th></tr></thead
      >
      <tbody>
        {#each days as d}
          <tr>
            <td>{d.day}</td>
            <td class="num">{d.n}</td>
            <td class="num">{d.medianMs == null ? '–' : (d.medianMs / 1000).toFixed(2)}</td>
            <td class="num">{d.accuracy == null ? '–' : `${Math.round(d.accuracy * 100)}%`}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
{/if}

<style>
  .chart {
    position: relative;
  }
  svg {
    width: 100%;
    height: auto;
    display: block;
    touch-action: none;
  }
  .grid {
    stroke: var(--grid);
    stroke-width: 1;
  }
  .base {
    stroke: var(--axis);
    stroke-width: 1;
  }
  .axis {
    fill: var(--ink-2);
    font-size: 11px;
  }
  .line {
    fill: none;
    stroke: var(--accent);
    stroke-width: 2;
    stroke-linejoin: round;
  }
  .dot {
    fill: var(--accent);
    stroke: var(--surface);
    stroke-width: 2;
  }
  .cross {
    stroke: var(--ink-2);
    stroke-width: 1;
  }
  .tip {
    position: absolute;
    top: 0;
    transform: translateX(-50%);
    background: var(--surface-3);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 0.4rem 0.6rem;
    display: flex;
    flex-direction: column;
    font-size: 0.8rem;
    pointer-events: none;
    white-space: nowrap;
  }
  .small {
    font-size: 0.8rem;
    padding: 0.2rem 0.5rem;
    margin-top: 0.4rem;
  }
  table {
    border-collapse: collapse;
    margin-top: 0.5rem;
    font-size: 0.85rem;
  }
  th,
  td {
    padding: 0.25rem 0.8rem;
    text-align: left;
    border-bottom: 1px solid var(--grid);
  }
  th {
    color: var(--ink-2);
    font-weight: 400;
  }
</style>
