<script lang="ts">
  // Which notes a drill uses, laid out like a piano: naturals along the bottom,
  // each black key's two names above the gap between its white keys. Presets on
  // top, scales below. The Fretboard page's option bars, with many on at once, or
  // just the piano to pick one note from.
  import { ai } from '../../../shared/ai';
  import { ROOTS, asShown } from '../../../shared/theory';
  import { NOTE_PICKS, type NotePick } from '../../../shared/types';
  import { KEY_ROWS, NOTE_PRESETS, sameSet, toggled } from '../lib/noteChoices';
  import PianoKeys from './PianoKeys.svelte';

  let {
    title,
    pick,
    notes,
    onPick,
    onChange,
  }: {
    title: string;
    pick: NotePick;
    /** The notes in use: only one when picking one. */
    notes: string[];
    onPick: (pick: NotePick) => void;
    onChange: (notes: string[]) => void;
  } = $props();

  const PICK_LABEL: Record<NotePick, string> = { one: ai('One'), multiple: ai('Multiple') };
</script>

<div class="picker-head">
  <h2>{title}</h2>
  <span class="seg small pick" role="group" aria-label={ai('Number of notes')}>
    {#each NOTE_PICKS as p}
      <button class:sel={pick === p} aria-pressed={pick === p} onclick={() => onPick(p)}>{PICK_LABEL[p]}</button>
    {/each}
  </span>
  {#if pick === 'multiple'}
    <span class="seg small" role="group" aria-label={ai('Note presets')}>
      {#each NOTE_PRESETS as p}
        <button class:sel={sameSet(notes, p.roots)} aria-pressed={sameSet(notes, p.roots)} title={p.title} aria-label={p.title} onclick={() => onChange([...p.roots])}>{p.label}</button>
      {/each}
    </span>
  {/if}
</div>
<PianoKeys label={title} on={notes} onPick={(n) => onChange(pick === 'one' ? [n] : toggled(notes, n, ROOTS))} />

{#if pick === 'multiple'}
  <h3>{ai('Scales')}</h3>
  <div class="picks scales" role="group" aria-label={ai('Scales')}>
    {#each KEY_ROWS as k}
      {@const on = sameSet(notes, k.roots)}
      <button class:on aria-pressed={on} onclick={() => onChange([...k.roots])} title={asShown(k.roots.join(' '))}>{asShown(k.major)} <i>{asShown(`${k.minor}m`)}</i></button>
    {/each}
  </div>
{/if}

<style>
  /* Beside the title, so it stays put when the presets come and go. */
  .pick {
    margin: 0 auto 0 0.5rem;
  }
  h3 {
    margin: 1rem 0 0.5rem;
  }
  .scales {
    grid-template-columns: repeat(6, 1fr);
  }
  .scales i {
    font-style: normal;
    opacity: 0.6;
  }
  @media (max-width: 620px) {
    .scales {
      grid-template-columns: repeat(3, 1fr);
    }
  }
</style>
