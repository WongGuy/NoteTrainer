<script lang="ts">
  // A small picture of an interval shape: the root, and where the answer is from it.
  let { strings, frets }: { strings: number; frets: number } = $props();
</script>

<svg viewBox="0 0 60 34" aria-hidden="true">
  {#each [-2, -1, 0, 1, 2] as s}<line x1="0" x2="60" y1={17 + 6 * s} y2={17 + 6 * s} class="string" />{/each}
  <line x1="30" y1="17" x2={30 + 6 * frets} y2={17 - 6 * strings} class="reach" />
  <circle cx="30" cy="17" r="3.6" class="root" />
  <circle cx={30 + 6 * frets} cy={17 - 6 * strings} r="3.6" class="answer" />
</svg>

<style>
  .string {
    stroke: color-mix(in oklab, var(--faint-color) 50%, var(--bg-color));
    stroke-width: 0.8;
  }
  .reach {
    stroke: var(--sub-color);
    stroke-width: 1.4;
  }
  .root {
    fill: var(--bg-color);
    stroke: var(--text-color);
    stroke-width: 1.6;
  }
  .answer {
    fill: var(--main-color);
  }
</style>
