<script lang="ts">
  // Every note name, laid out like a piano: naturals along the bottom, each black
  // key's two names above the gap between its white keys.
  import { BLACK_KEYS, NATURALS } from '../lib/noteChoices';
  import { asShown } from '../../../shared/theory';

  let { label, on, onPick }: { label: string; /** The notes lit. */ on: readonly string[]; onPick: (note: string) => void } = $props();
</script>

{#snippet key(n: string)}
  <button class:on={on.includes(n)} aria-pressed={on.includes(n)} onclick={() => onPick(n)}>{asShown(n)}</button>
{/snippet}

<div class="picks piano" role="group" aria-label={label}>
  {#each BLACK_KEYS as b}
    <!-- Two columns per white key, so this sits half a key to the right of the one before it. -->
    <span class="black" style:grid-column={`${2 * b.after + 2} / span 2`}>{@render key(b.sharp)}{@render key(b.flat)}</span>
  {/each}
  {#each NATURALS as n, i}
    <span class="white" style:grid-column={`${2 * i + 1} / span 2`}>{@render key(n)}</span>
  {/each}
</div>

<style>
  .piano {
    grid-template-columns: repeat(14, 1fr);
    row-gap: 0.35rem;
  }
  .black,
  .white {
    display: flex;
    gap: 2px;
  }
  .black {
    grid-row: 1;
    padding-inline: 5px;
  }
  .white {
    grid-row: 2;
  }
  .black > :global(button),
  .white > :global(button) {
    flex: 1;
  }
</style>
