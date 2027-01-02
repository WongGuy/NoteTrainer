<script lang="ts">
  // Which intervals are asked: a column per degree, sharps above and flats below.
  import { ai } from '../../../shared/ai';
  import { DRILL_INTERVALS, INTERVAL_PRESETS, type IntervalPreset } from '../../../shared/intervals';
  import { asShown } from '../../../shared/theory';
  import { INTERVAL_PRESET_LABEL, intervalPreset, toggled } from '../lib/noteChoices';

  let { title, intervals, onChange }: { title: string; intervals: string[]; onChange: (intervals: string[]) => void } = $props();

  const PRESETS = Object.keys(INTERVAL_PRESETS) as IntervalPreset[];
  const DEGREES = ['2', '3', '4', '5', '6', '7', '8', '9', '11', '13'];
  const ROWS = ['#', '', 'b'];
  const cells = DRILL_INTERVALS.map((name) => {
    const degree = name.replace(/[#b]/, '');
    return { name, col: DEGREES.indexOf(degree) + 1, row: ROWS.indexOf(name.slice(0, -degree.length)) + 1 };
  });
  let preset = $derived(intervalPreset(intervals));
</script>

<div class="picker-head">
  <h2>{title}</h2>
  <span class="seg small" role="group" aria-label={ai('Interval presets')}>
    {#each PRESETS as p}
      <button class:sel={preset === p} aria-pressed={preset === p} onclick={() => onChange([...INTERVAL_PRESETS[p]])}>{INTERVAL_PRESET_LABEL[p]}</button>
    {/each}
  </span>
</div>
<div class="picks intervals" role="group" aria-label={title}>
  {#each cells as c}
    {@const on = intervals.includes(c.name)}
    <button
      class:on
      aria-pressed={on}
      style:grid-column={c.col}
      style:grid-row={c.row}
      onclick={() => onChange(toggled(intervals, c.name, DRILL_INTERVALS))}>{asShown(c.name)}</button
    >
  {/each}
</div>

<style>
  .intervals {
    grid-template-columns: repeat(10, 1fr);
    row-gap: 0.35rem;
  }
</style>
