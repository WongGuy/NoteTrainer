<script lang="ts">
  // A small picture of a chord shape on its four frets, high string on top, the root in the main color.
  import { SHAPE_FRETS, type ChordShape } from '../../../shared/chordShapes';

  let { shape }: { shape: ChordShape } = $props();

  const FRET_W = 16;
  const ROW_H = 10;
  const PAD = 6;
  const W = SHAPE_FRETS * FRET_W;
  const H = 5 * ROW_H;
  const fx = (at: number) => PAD + (at - shape.low + 0.5) * FRET_W;
  const sy = (s: number) => PAD + (s - 1) * ROW_H;
</script>

<svg viewBox={`0 0 ${W + 2 * PAD} ${H + 2 * PAD}`} aria-hidden="true">
  {#each { length: SHAPE_FRETS + 1 } as _, i}<line x1={PAD + i * FRET_W} x2={PAD + i * FRET_W} y1={PAD} y2={PAD + H} class="wire" />{/each}
  {#each [1, 2, 3, 4, 5, 6] as s}<line x1={PAD} x2={PAD + W} y1={sy(s)} y2={sy(s)} class="string" />{/each}
  {#if !shape.rootPlayed}<circle cx={fx(0)} cy={sy(shape.rootString)} r="4" class="unplayed" />{/if}
  {#each shape.notes as n}<circle cx={fx(n.at)} cy={sy(n.string)} r="4.6" class="note" class:root={n.label === '1'} />{/each}
</svg>

<style>
  svg {
    display: block;
    width: 100%;
    height: auto;
  }
  .string,
  .wire {
    stroke: color-mix(in oklab, var(--faint-color) 60%, var(--sub-alt-color));
    stroke-width: 0.9;
  }
  .note {
    fill: var(--text-color);
  }
  .note.root {
    fill: var(--main-color);
  }
  .unplayed {
    fill: var(--sub-alt-color);
    stroke: var(--main-color);
    stroke-width: 1.4;
  }
</style>
