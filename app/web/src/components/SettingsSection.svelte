<script lang="ts">
  // A settings group, after Monkeytype's settings page: a big sub-colored title
  // that folds the group away, then its settings spaced 2rem apart.
  import type { Snippet } from 'svelte';
  import { slide } from 'svelte/transition';

  let {
    id,
    title,
    children,
    open = $bindable(true),
    flush = false,
  }: {
    id: string;
    title: string;
    children: Snippet;
    open?: boolean;
    /** No space after the settings: the page puts more of this group right after it. */
    flush?: boolean;
  } = $props();
</script>

<section class="group" {id}>
  <button class="ghost title" aria-expanded={open} onclick={() => (open = !open)}>
    <svg class="chevron" class:closed={!open} viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
    {title}
  </button>
  {#if open}
    <div class="body" transition:slide={{ duration: 125 }}>
      {@render children()}
      {#if !flush}<div class="spacer"></div>{/if}
    </div>
  {/if}
</section>

<style>
  .group {
    scroll-margin-top: 2rem;
  }
  .title.title {
    font-size: 2.25rem;
    line-height: 1.25;
    padding: 0;
    gap: 1rem;
    margin-bottom: 2rem;
  }
  .chevron {
    width: 0.75em;
    height: 0.75em;
    fill: none;
    stroke: currentColor;
    stroke-width: 3;
    stroke-linecap: round;
    stroke-linejoin: round;
    transition: transform 0.125s;
  }
  .chevron.closed {
    transform: rotate(-90deg);
  }
  .body {
    display: grid;
    gap: 2rem;
  }
  .spacer {
    height: 4rem;
  }
</style>
