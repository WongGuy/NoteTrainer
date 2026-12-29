<script lang="ts">
  // A trash can with what can be deleted: the chart, or the playlist picked. Asks first.
  import { ai } from '../../../shared/ai';
  import { FAVORITES, deleteChart, deletePlaylist, onlyIn } from '../lib/charts.svelte';
  import PopupButton from './PopupButton.svelte';

  let { id, playlist }: { /** The chart in use. */ id: string; playlist: string | null } = $props();

  /** What is about to be deleted. */
  let confirming = $state<'chart' | 'playlist' | null>(null);

  function remove() {
    if (confirming === 'playlist') deletePlaylist(playlist!);
    else deleteChart(id);
  }

  function deleteLabel(): string {
    const n = confirming === 'playlist' ? onlyIn(playlist!).length : 0;
    return n ? ai(`Delete ${n} ${n === 1 ? 'Chart' : 'Charts'}`) : ai('Delete');
  }
</script>

<PopupButton label={ai('Trash')} icon hover hold={confirming != null} onClose={() => (confirming = null)}>
  {#snippet face()}
    <svg class="line" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linejoin="round" d="M4 6.5h16M9 6.5V3.5h6v3M6 6.5l1 14h10l1-14M10 11v5.5M14 11v5.5" /></svg>
  {/snippet}
  {#snippet children(close)}
    <div class="menu">
      {#if confirming}
        <button
          class="danger"
          onclick={(e) => {
            if (e.detail > 1) return; // the second half of a double click on the option before it
            remove();
            close();
          }}>{deleteLabel()}</button
        >
        <button onclick={close}>{ai('Cancel')}</button>
      {:else}
        <button onclick={() => (confirming = 'chart')}>{ai('Delete Chart')}</button>
        {#if playlist != null && playlist !== FAVORITES}<button onclick={() => (confirming = 'playlist')}>{ai('Delete Playlist')}</button>{/if}
      {/if}
    </div>
  {/snippet}
</PopupButton>

<style>
  .menu {
    display: grid;
    gap: 0.6rem;
  }
  button {
    white-space: nowrap;
  }
</style>
