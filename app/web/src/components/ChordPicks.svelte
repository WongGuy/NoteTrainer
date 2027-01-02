<script lang="ts">
  // What the next session plays, above Start: the mix, or the chords picked on the map.
  // Those can be dropped here, a whole lesson at once, or have the other chords added.
  import { ai } from '../../../shared/ai';
  import { LESSONS } from '../../../shared/chordTree';
  import { asShown } from '../../../shared/theory';
  import { MAP_ORDER } from '../lib/chordMap';
  import { addOthers, othersAdded, pickedChords, togglePicks } from '../lib/chords.svelte';

  let picked = $derived(pickedChords());
  /** In the map's order: a lesson picked whole goes by its name. */
  let chips = $derived(
    LESSONS.flatMap((label, i) => {
      const all = MAP_ORDER.filter((c) => c.lesson === i);
      const on = all.filter((c) => picked.includes(c));
      return on.length === all.length ? [{ label, chords: all }] : on.map((c) => ({ label: c.label, chords: [c] }));
    }),
  );
</script>

<div class="plays">
  {#each chips as c (c.label)}
    <button class="pick" aria-label={ai(`Remove ${asShown(c.label)}`)} onclick={() => togglePicks(c.chords)}>{asShown(c.label)}<span aria-hidden="true">×</span></button>
  {:else}
    <span class="mix">{ai('Mix')}</span>
  {/each}
  {#if picked.length}
    <label class="check">
      <input type="checkbox" role="switch" class="switch" checked={othersAdded()} onchange={(e) => addOthers(e.currentTarget.checked)} />
      Include other chords
    </label>
  {/if}
</div>

<style>
  /* As tall with picks as without, so Start stays put. */
  .plays {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    min-height: 2.75rem;
  }
  .mix {
    font-size: 1.25rem;
  }
  .pick {
    min-height: 2.75rem;
    background: color-mix(in oklab, var(--text-color) 90%, var(--bg-color));
    color: var(--bg-color);
  }
  .pick:hover {
    background: var(--text-color);
  }
  .check {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 2.75rem;
    margin-left: 0.5rem;
    font-size: 0.9rem;
    color: var(--sub-color);
    cursor: pointer;
  }
</style>
