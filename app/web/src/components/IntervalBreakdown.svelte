<script lang="ts">
  // A round's speed and accuracy for each interval (or kind of chord) asked, a column each.
  import { ai } from '../../../shared/ai';
  import type { RoundSummary } from '../../../shared/fretboard';
  import { DRILL_INTERVALS } from '../../../shared/intervals';
  import { statsByName } from '../lib/breakdown';
  import BreakdownTable from './BreakdownTable.svelte';

  let {
    history,
    names = DRILL_INTERVALS,
    title = ai('interval'),
  }: {
    history: RoundSummary['history'];
    /** The intervals a drill can ask, in column order. */
    names?: readonly string[];
    title?: string;
  } = $props();
</script>

<BreakdownTable {title} groups={statsByName(history, names).map((c) => ({ name: c.name, columns: [c] }))} />
