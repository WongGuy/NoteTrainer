<script lang="ts">
  // The chart's key, and the keys it can be moved to.
  import { ai } from '../../../shared/ai';
  import { keyName, keysFor } from '../../../shared/chart';
  import { asShown } from '../../../shared/theory';
  import PopupButton from './PopupButton.svelte';

  let { key, written, onPick }: { key: string; /** The key it is written in. */ written: string; onPick: (key: string) => void } = $props();
</script>

<PopupButton label={ai(`Key: ${asShown(keyName(key))}`)}>
  {#snippet face()}{asShown(keyName(key))}{/snippet}
  {#snippet children(close)}
    <div class="keys" role="group" aria-label={ai('Key')}>
      {#each keysFor(written) as k (k)}
        <button
          class:written={k === written}
          aria-pressed={k === key}
          title={k === written ? ai('Original key') : undefined}
          onclick={() => {
            close();
            onPick(k);
          }}>{asShown(keyName(k))}</button
        >
      {/each}
    </div>
  {/snippet}
</PopupButton>

<style>
  .keys {
    display: grid;
    grid-template-columns: repeat(6, 1fr);
    gap: 0.3rem;
  }
  button {
    padding: 0.4em 0.6em;
  }
  .written {
    box-shadow: inset 0 0 0 1px var(--sub-color);
  }
  @media (max-width: 620px) {
    .keys {
      grid-template-columns: repeat(3, 1fr);
    }
  }
</style>
