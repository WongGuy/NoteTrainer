<script lang="ts">
  // What a tooltip says about a box on one day or in one session: the chart's
  // hovered point, and the board's box while picking or dragging one.
  import { ai } from '../../../shared/ai';
  import type { FretBox } from '../../../shared/fretboard';
  import type { ColorBy } from '../../../shared/types';
  import { boxName, fmtValue, type BoxStats } from '../lib/fretTrend';
  import { NO_TRIES } from '../lib/labels';

  let { box, stats, colorBy }: { box: FretBox; stats: BoxStats | null; colorBy: ColorBy } = $props();
  const fmt = (v: number) => fmtValue(v, colorBy);
</script>

<strong>{boxName(box)}</strong>
{#if stats}
  <span class="num"
    >{colorBy === 'speed' ? ai(`${fmt(stats.v)} notes/min`) : ai(`${fmt(stats.v)} accuracy`)}
    <span class="muted">({fmt(stats.lo)}–{fmt(stats.hi)})</span></span
  >
  <span class="num">{stats.n} {stats.n === 1 ? ai('try') : ai('tries')}</span>
  <span class="muted num">{stats.when}</span>
{:else}
  <span class="muted">{NO_TRIES}</span>
{/if}
