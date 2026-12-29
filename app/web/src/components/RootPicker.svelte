<script lang="ts">
  // Where a drill's roots can be: at random or fixed frets, or on the chosen notes.
  import { ai } from '../../../shared/ai';
  import { ROOT_FRETS } from '../../../shared/intervals';
  import { FRET_PICKS, askedRoots, fretRange, type FretPick, type RootPicks } from '../../../shared/types';
  import { ROOT_BY_LABEL } from '../lib/labels';
  import FretRangePicker from './FretRangePicker.svelte';
  import NotesPicker from './NotesPicker.svelte';

  let { value, onChange }: { value: RootPicks; onChange: (patch: Partial<RootPicks>) => void } = $props();

  const PICK_LABEL: Record<FretPick, string> = { random: 'Random', fixed: 'Fixed' };
</script>

<section class="panel" aria-label={ROOT_BY_LABEL[value.by]}>
  {#if value.by === 'fret'}
    <div class="picker-head">
      <h2>{ROOT_BY_LABEL.fret}</h2>
      <span class="seg small" role="group" aria-label={ai('Root fret')}>
        {#each FRET_PICKS as p}
          <button class:sel={value.fretPick === p} aria-pressed={value.fretPick === p} onclick={() => onChange({ fretPick: p })}>{PICK_LABEL[p]}</button>
        {/each}
      </span>
    </div>
    {#if value.fretPick === 'fixed'}
      <div class="picks frets num" role="group" aria-label={ROOT_BY_LABEL.fret}>
        {#each ROOT_FRETS as f}
          <button class:on={value.fret === f} aria-pressed={value.fret === f} onclick={() => onChange({ fret: f })}>{f}</button>
        {/each}
      </div>
    {:else}
      <FretRangePicker title={ROOT_BY_LABEL.fret} range={fretRange(value)} onChange={(r) => onChange({ fretRange: r })} />
    {/if}
  {:else}
    <NotesPicker
      title={ROOT_BY_LABEL.note}
      pick={value.notePick ?? 'multiple'}
      notes={askedRoots(value)}
      onPick={(notePick) => onChange({ notePick })}
      onChange={(notes) => onChange(value.notePick === 'one' ? { root: notes[0] } : { roots: notes })}
    />
  {/if}
</section>
