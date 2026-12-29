<script lang="ts">
  // What a drill says of its root: the fret it is at, or the note it is.
  import { ai } from '../../../shared/ai';
  import { ROOT_BY_LABEL } from '../lib/labels';
  import { INTERVAL_BY, type IntervalBy } from '../../../shared/types';

  let { value, onChange }: { value: IntervalBy; onChange: (by: IntervalBy) => void } = $props();
</script>

<span class="seg" role="group" aria-label={ai('Show root as')}>
  {#each INTERVAL_BY as by}
    <button class:sel={value === by} aria-pressed={value === by} onclick={() => onChange(by)}>{ROOT_BY_LABEL[by]}</button>
  {/each}
</span>
