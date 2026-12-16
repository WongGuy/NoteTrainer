<script lang="ts">
  // One setting, laid out like Monkeytype's: a small sub-colored title, then
  // the description on the left and the controls on the right (stacked on
  // narrow screens), then anything full width.
  import type { Snippet } from 'svelte';

  let {
    title,
    badge,
    description,
    inputs,
    full,
  }: {
    title?: string;
    /** Shown after the title (e.g. a "changed" tag). */
    badge?: Snippet;
    description?: Snippet | string;
    inputs?: Snippet;
    full?: Snippet;
  } = $props();
</script>

<div class="setting">
  {#if title}
    <h3>{title}{@render badge?.()}</h3>
  {/if}
  {#if description || inputs}
    <div class="row">
      <div class="desc">
        {#if typeof description === 'string'}{description}{:else}{@render description?.()}{/if}
      </div>
      {#if inputs}<div class="inputs">{@render inputs()}</div>{/if}
    </div>
  {/if}
  {@render full?.()}
</div>

<style>
  .setting {
    display: grid;
    gap: 0.5rem;
  }
  h3 {
    display: flex;
    align-items: center;
    gap: 0.5em;
    font-size: 1rem;
    color: var(--sub-color);
  }
  .row {
    display: grid;
    grid-template-columns: 1fr;
    gap: 0.5rem;
  }
  .desc:empty {
    display: none;
  }
  @media (min-width: 768px) {
    .row {
      grid-template-columns: 1fr 1fr;
      column-gap: 2rem;
    }
    .desc:empty {
      display: block;
    }
  }
  @media (min-width: 1024px) {
    .row {
      grid-template-columns: 1.5fr 1fr;
    }
  }
  @media (min-width: 1280px) {
    .row {
      grid-template-columns: 2fr 1fr;
    }
  }
  .inputs {
    display: grid;
    gap: 0.5rem;
    align-content: start;
  }
</style>
