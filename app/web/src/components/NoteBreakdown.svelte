<script lang="ts">
  // A Fretboard round's speed and accuracy for each note asked, with its average speed
  // before the round. A note the box holds more than once has a column per square,
  // labeled by octave (in the All box, by string).
  import { ai } from '../../../shared/ai';
  import { isAllBox, type FretBox, type RoundSummary } from '../../../shared/fretboard';
  import { stringNames } from '../../../shared/instruments';
  import { statsByNote } from '../lib/breakdown';
  import BreakdownTable from './BreakdownTable.svelte';

  let {
    history,
    averages,
    box,
    tuning,
  }: {
    history: RoundSummary['history'];
    /** Notes per minute per square and name before the round (see spelledKey). */
    averages: Readonly<Record<string, number>>;
    /** The box the round was played in. */
    box: FretBox;
    tuning: readonly number[];
  } = $props();

  let all = $derived(isAllBox(box, tuning));
  let strings = $derived(stringNames(tuning));
  let notes = $derived(statsByNote(history, box, tuning, averages));
</script>

<BreakdownTable
  title={ai('note')}
  partTitle={notes.some((n) => n.split) ? (all ? ai('string') : ai('octave')) : undefined}
  averages
  groups={notes.map((n) => ({
    name: n.name,
    columns: n.squares.map((s) => ({
      ...s,
      part: !n.split ? undefined : all ? strings[s.cell.string - 1] : Math.floor(s.cell.midi / 12) - 1,
    })),
  }))}
/>
