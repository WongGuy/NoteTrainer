<script lang="ts">
  // A popup over a dimmed page, like Monkeytype's modals. The native dialog
  // handles focus and Escape; a click on the dimmed area closes it too.
  import type { Snippet } from 'svelte';

  let { open = $bindable(false), title, children }: { open: boolean; title: string; children: Snippet } = $props();
  let dialog: HTMLDialogElement;

  $effect(() => {
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  });
</script>

<dialog
  bind:this={dialog}
  aria-label={title}
  onclose={() => (open = false)}
  onmousedown={(e) => {
    if (e.target === dialog) open = false;
  }}
>
  {#if open}
    <div class="box">
      <h2>{title}</h2>
      {@render children()}
    </div>
  {/if}
</dialog>

<style>
  dialog {
    padding: 0;
    border: none;
    background: transparent;
    color: var(--text-color);
    max-width: none;
    max-height: none;
    width: 100%;
    height: 100%;
    display: none;
    place-items: center;
  }
  dialog[open] {
    display: grid;
    animation: fade-in 0.125s ease-out;
  }
  dialog::backdrop {
    background: rgb(0 0 0 / 0.75);
    animation: fade-in 0.125s ease-out;
  }
  .box {
    width: min(32rem, calc(100vw - 2rem));
    background: var(--bg-color);
    border-radius: var(--roundness);
    padding: 2rem;
    display: grid;
    gap: 1rem;
  }
  h2 {
    font-size: 1.5rem;
  }
  @keyframes fade-in {
    from {
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    dialog[open],
    dialog::backdrop {
      animation: none;
    }
  }
</style>
