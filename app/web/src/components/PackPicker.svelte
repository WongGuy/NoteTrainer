<script lang="ts">
  // The chord pack to learn, and how far along its chords are: a square per shape,
  // filled once known and outlined while it is being learned.
  import { ai } from '../../../shared/ai';
  import { PACK_CHORDS, type ChordPack } from '../../../shared/chordShapes';
  import type { ChordDeck } from '../../../shared/chordSrs';
  import { PAGE_LABEL } from '../lib/labels';
  import PackSwitch from './PackSwitch.svelte';

  let { pack, deck, onChange }: { pack: ChordPack; /** Missing: not loaded yet. */ deck?: ChordDeck; onChange: (pack: ChordPack) => void } = $props();
</script>

<section class="panel" aria-label={PAGE_LABEL.chords}>
  <div class="picker-head">
    <h2>{PAGE_LABEL.chords}</h2>
    <PackSwitch {pack} {onChange} small />
  </div>
  <div class="picks kinds" class:many={PACK_CHORDS[pack].length > 8}>
    {#each PACK_CHORDS[pack] as { type, shapes }}
      {@const states = shapes.map((s) => deck?.progress(s.id) ?? 'new')}
      {@const known = states.filter((s) => s === 'known').length}
      <div class="kind">
        <span>{type}</span>
        <span class="pips" role="img" aria-label={ai(`${known} of ${shapes.length} known`)}>
          {#each states as s}<i class={s}></i>{/each}
        </span>
      </div>
    {/each}
  </div>
</section>

<style>
  .kinds {
    grid-template-columns: repeat(auto-fit, minmax(5rem, 1fr));
  }
  .kinds.many {
    grid-template-columns: repeat(4, 1fr);
  }
  .kind {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.45rem;
    padding: 0.55rem 0.25rem 0.6rem;
    font-size: 0.9rem;
    color: var(--sub-color);
  }
  .pips {
    display: flex;
    gap: 3px;
  }
  .pips i {
    width: 9px;
    height: 9px;
    border-radius: 2px;
    background: color-mix(in oklab, var(--faint-color) 40%, var(--sub-alt-color));
  }
  .pips i.known {
    background: var(--main-color);
  }
  .pips i.learning {
    background: none;
    box-shadow: inset 0 0 0 2px var(--main-color);
  }
</style>
