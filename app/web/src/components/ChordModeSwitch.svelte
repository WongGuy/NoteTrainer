<script lang="ts">
  // Above Start on Chord Tones: random roots, or the changes of a song.
  import { ai } from '../../../shared/ai';
  import { charts, setChartMode } from '../lib/charts.svelte';

  const MODES = [
    { on: false, label: ai('Random') },
    { on: true, label: ai('Chart') },
  ];
</script>

<span class="seg" role="group" aria-label={ai('Chords from')}>
  {#each MODES as m}
    <button class:sel={charts.on === m.on} aria-pressed={charts.on === m.on} onclick={() => setChartMode(m.on)}>{m.label}</button>
  {/each}
</span>
