<script lang="ts" module>
  /** Closes the box that is open: there is one at a time. */
  let shut: (() => void) | undefined;
</script>

<script lang="ts">
  // A button that opens a small box under it, on a click or (`hover`) under the mouse.
  // Closed by the button, Escape, a click elsewhere, or the mouse leaving if it opened it.
  import { onDestroy, tick, type Snippet } from 'svelte';
  import { blurAfterMouse } from '../lib/focus';

  let {
    label,
    icon = false,
    hover = false,
    hold = false,
    align = 'left',
    face,
    children,
    onClose,
  }: {
    label: string;
    icon?: boolean;
    hover?: boolean;
    /** Stay open when the mouse leaves. */
    hold?: boolean;
    /** The side of the button the box lines up with. */
    align?: 'left' | 'right';
    /** What is on the button. */
    face: Snippet;
    children: Snippet<[close: () => void]>;
    onClose?: () => void;
  } = $props();

  let root: HTMLElement;
  let button: HTMLButtonElement;
  let open = $state(false);
  /** The mouse is over the button or the box. */
  let over = false;
  let leaving: ReturnType<typeof setTimeout> | undefined;

  function show() {
    if (open) return;
    shut?.();
    shut = close;
    open = true;
  }

  function close() {
    if (!open) return;
    open = false;
    if (shut === close) shut = undefined;
    onClose?.();
  }

  function onClick(e: MouseEvent & { currentTarget: HTMLElement }) {
    // Under the mouse it is open already: a click then only gets its text box ready.
    if (open && !over) close();
    else {
      show();
      void tick().then(() => root.querySelector('input')?.focus());
    }
    blurAfterMouse(e);
  }

  function onEnter(e: PointerEvent) {
    if (!hover || e.pointerType !== 'mouse') return;
    clearTimeout(leaving);
    over = true;
    show();
  }

  function onLeave() {
    if (!over) return;
    over = false;
    // A moment to come back, and not while something in it is in use.
    leaving = setTimeout(() => {
      if (!hold && !root.contains(document.activeElement)) close();
    }, 150);
  }

  onDestroy(() => {
    clearTimeout(leaving);
    if (shut === close) shut = undefined;
  });
</script>

<svelte:window
  onpointerdown={(e) => {
    if (open && !root.contains(e.target as Node)) close();
  }}
  onkeydown={(e) => {
    if (!open || e.key !== 'Escape') return;
    if (root.contains(document.activeElement)) button.focus();
    close();
  }}
/>

<!-- svelte-ignore a11y_no_static_element_interactions (the button does the same) -->
<span bind:this={root} onpointerenter={onEnter} onpointerleave={onLeave}>
  <button class={icon ? 'icon-button' : 'small'} class:active={open} aria-expanded={open} aria-label={label} bind:this={button} onclick={onClick}>
    {@render face()}
  </button>
  {#if open}
    <div class="pop {align}"><div class="box">{@render children(close)}</div></div>
  {/if}
</span>

<style>
  span {
    position: relative;
    display: flex;
  }
  .small {
    font-size: 0.85rem;
    padding: 0.3rem 0.7rem;
  }
  /* The gap is part of it, so the mouse can cross. */
  .pop {
    position: absolute;
    z-index: 10;
    top: 100%;
    padding-top: 0.3rem;
  }
  .left {
    left: 0;
  }
  .right {
    right: 0;
  }
  .box {
    padding: 0.6rem;
    background: var(--bg-color);
    border-radius: var(--roundness);
    box-shadow: 0 0 0 1px var(--faint-color);
  }
</style>
