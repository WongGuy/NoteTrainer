<script lang="ts">
  // Guitar | Bass. Shown only to users who play both. One choice for the whole
  // app: switching here switches the input, detection settings, drills and stats.
  import { ai } from '../../../shared/ai';
  import { INSTRUMENT_IDS } from '../../../shared/instruments';
  import { bothInstruments, instrument, setInstrument } from '../lib/settings.svelte';
  import { fret } from '../lib/fretboard.svelte';
  import { INSTRUMENT_LABEL } from '../lib/instruments';

  let locked = $derived(fret.phase === 'running');
</script>

{#if bothInstruments()}
  <span class="seg" role="group" aria-label={ai('Instrument')} title={locked ? ai('Locked until fretboard session is ended') : undefined}>
    {#each INSTRUMENT_IDS as id}
      <button class:sel={instrument() === id} aria-pressed={instrument() === id} disabled={locked} onclick={() => setInstrument(id)}
        >{INSTRUMENT_LABEL[id]}</button
      >
    {/each}
  </span>
{/if}

<style>
  .seg {
    display: inline-flex;
    background: var(--sub-alt-color);
    border-radius: var(--roundness);
    padding: 0 0.4rem;
    flex: none;
  }
  .seg button {
    background: transparent;
    color: var(--sub-color);
    font-size: 0.85rem;
    padding: 0.3rem 0.5rem;
  }
  .seg button:hover:not(:disabled) {
    background: transparent;
    color: var(--text-color);
  }
  .seg button.sel {
    background: transparent;
    color: var(--main-color);
  }
</style>
