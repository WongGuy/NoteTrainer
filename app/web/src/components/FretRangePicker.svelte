<script lang="ts">
  // A range of root frets: drag across it, or click one end and then the other.
  import { ROOT_FRETS } from '../../../shared/intervals';

  let { title, range, onChange }: { title: string; range: [number, number]; onChange: (range: [number, number]) => void } = $props();

  /** The end clicked first, until the other one is. */
  let first = $state<number | null>(null);
  let hovered = $state<number | null>(null);
  /** Where the mouse went down. */
  let pressed: number | null = null;

  const between = (a: number, b: number): [number, number] => [Math.min(a, b), Math.max(a, b)];
  /** The range, or what it would be with the hovered fret as its other end. */
  let shown = $derived(first != null && hovered != null ? between(first, hovered) : range);

  function click(f: number) {
    onChange(between(first ?? f, f));
    first = first == null ? f : null;
  }

  function enter(e: PointerEvent, f: number) {
    if (e.pointerType === 'mouse') hovered = f;
    if (pressed == null || !(e.buttons & 1)) return;
    first = null;
    onChange(between(pressed, f));
  }
</script>

<svelte:window onpointerup={() => (pressed = null)} />

<div class="picks frets num" role="group" aria-label={title} onpointerleave={() => (hovered = null)}>
  {#each ROOT_FRETS as f}
    {@const on = f >= shown[0] && f <= shown[1]}
    <button class:on aria-pressed={on} onpointerdown={() => (pressed = f)} onpointerenter={(e) => enter(e, f)} onclick={() => click(f)}>{f}</button>
  {/each}
</div>
