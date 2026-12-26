<script lang="ts">
  // The grid, speeds and dates behind the Stats page's fretboard charts (an SVG group).
  import { H, M, W, dateAxis, type Scales, type Slot } from '../lib/trendPlot';

  let { slots, scale }: { slots: readonly Slot[]; scale: Scales } = $props();
  let axis = $derived(dateAxis(slots, scale));
</script>

{#each scale.ticks as t}
  <line class="grid" x1={M.left} x2={W - M.right} y1={scale.y(t)} y2={scale.y(t)} />
  <text class="axis" x={M.left - 8} y={scale.y(t) + 4} text-anchor="end">{t}</text>
{/each}
{#each axis.lines as l}
  <line class="day-line" class:gap={l.gap} x1={l.x} x2={l.x} y1={M.top} y2={H - M.bottom} />
{/each}
{#each axis.labels as l}
  <text class="axis" x={l.x} y={H - 8} text-anchor="middle">{l.label}</text>
{/each}

<style>
  .grid {
    stroke: var(--grid);
    stroke-width: 1;
  }
  .day-line {
    stroke: var(--sub-color);
    stroke-width: 1;
    opacity: 0.3;
  }
  .day-line.gap {
    stroke-dasharray: 3 3;
    opacity: 0.7;
  }
  .axis {
    fill: var(--ink-2);
    font-size: 11px;
  }
</style>
