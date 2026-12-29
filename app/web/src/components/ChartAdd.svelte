<script lang="ts">
  // A + that opens the ways to add a chart: write one, or paste some.
  import { ai } from '../../../shared/ai';
  import { editChart } from '../lib/charts.svelte';
  import ChartImport from './ChartImport.svelte';
  import PopupButton from './PopupButton.svelte';

  let { onAdded }: { onAdded: () => void } = $props();

  let error = $state<string>();
</script>

<PopupButton label={ai('Add Chart')} icon hover align="right" onClose={() => (error = undefined)}>
  {#snippet face()}
    <svg class="line" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v16M4 12h16" /></svg>
  {/snippet}
  {#snippet children(close)}
    <div class="add">
      <button
        onclick={() => {
          close();
          editChart();
        }}>{ai('New Chart')}</button
      >
      <ChartImport
        onError={(e) => {
          error = e;
          if (e) return;
          close();
          onAdded();
        }}
      />
      {#if error}<p class="error" role="alert">{error}</p>{/if}
    </div>
  {/snippet}
</PopupButton>

<style>
  .add {
    display: grid;
    gap: 0.6rem;
  }
  p {
    margin: 0;
  }
</style>
