<script lang="ts">
  // A heatmap's legend: the gradient with its values, then how squares with few
  // tries and none are drawn.
  import type { Snippet } from 'svelte';
  import { FILL_TRIES } from '../../../shared/fretboard';
  import type { ColorBy } from '../../../shared/types';
  import { FAINT_OPACITY, HEAT_TICKS } from '../lib/heat';
  import { NO_TRIES } from '../lib/labels';
  import { synced } from '../lib/settings.svelte';
  import { activeTheme, heatCss, heatFill } from '../lib/themes';

  let {
    title,
    colorBy,
    children,
  }: {
    title: string;
    colorBy: ColorBy;
    /** More swatches, after the others. */
    children?: Snippet;
  } = $props();

  let theme = $derived(activeTheme(synced.settings));
  let scale = $derived(HEAT_TICKS[colorBy]);
</script>

<div class="legend" aria-label={title}>
  <span class="legend-title">{title}</span>
  <!-- Worst on the left, best on the right. -->
  <span class="ramp">
    <span class="bar" style:background={heatCss(theme.heat, 17)}></span>
    <span class="ticks">
      {#each scale.ticks as t, i}
        <span class="lab" style:left="{(100 * i) / (scale.ticks.length - 1)}%">{t}{scale.unit}</span>
      {/each}
    </span>
  </span>
  <span class="swatch-cell">
    <span class="swatch faint" style:background={heatFill(theme, 0.5).fill} style:opacity={FAINT_OPACITY}></span>
    <span class="lab">&lt;{FILL_TRIES} tries</span>
  </span>
  <span class="swatch-cell">
    <span class="swatch empty"></span>
    <span class="lab">{NO_TRIES}</span>
  </span>
  {@render children?.()}
</div>

<style>
  .legend {
    display: flex;
    align-items: center;
    gap: 1rem;
    flex-wrap: wrap;
    margin-top: 0.6rem;
    font-size: 0.78rem;
    color: var(--ink-2);
  }
  .ramp {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    width: 20rem;
    max-width: 100%;
  }
  .bar {
    height: 0.7rem;
    border-radius: 3px;
  }
  /* Tick labels under the bar: the ends flush with its edges, the rest centered. */
  .ticks {
    position: relative;
    height: 1.2em;
  }
  .ticks .lab {
    position: absolute;
    top: 0;
    transform: translateX(-50%);
  }
  .ticks .lab:first-child {
    transform: none;
  }
  .ticks .lab:last-child {
    transform: translateX(-100%);
  }
  .swatch-cell {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.15rem;
  }
  .swatch {
    width: 1.6rem;
    height: 0.7rem;
    border-radius: 3px;
  }
  .swatch.empty {
    background: var(--surface-2);
    border: 1px dashed var(--axis);
  }
  .lab {
    font-variant-numeric: tabular-nums;
  }
</style>
