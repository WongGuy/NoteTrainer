<script lang="ts">
  import { ai } from '../../../shared/ai';
  import { CHORD_PACKS, type ChordPack } from '../../../shared/chordShapes';
  import { PACK_LABEL } from '../lib/labels';

  let { pack, onChange, small = false }: { pack: ChordPack; onChange: (pack: ChordPack) => void; small?: boolean } = $props();
</script>

<span class="seg" class:small role="group" aria-label={ai('Chord pack')}>
  {#each CHORD_PACKS as p}
    <button class:sel={pack === p} aria-pressed={pack === p} onclick={() => onChange(p)}>{PACK_LABEL[p]}</button>
  {/each}
</span>
