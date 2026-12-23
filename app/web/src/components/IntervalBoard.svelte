<script lang="ts">
  // A close-up of the neck for the intervals drill: the root's square, with four
  // frets either side, and the string to play on. The root is always in the
  // middle column, so only the neck around it changes; near the nut the neck
  // starts partway in. Looks like Fretboard.svelte: high string on top.
  import { ai } from '../../../shared/ai';
  import { REACH } from '../../../shared/intervals';
  import { stringNames } from '../../../shared/instruments';
  import { pitchAt } from '../../../shared/fretboard';

  let {
    tuning,
    root,
    label,
    answer,
    fourths,
    due,
    reveal,
  }: {
    /** Open strings, lowest first. */
    tuning: readonly number[];
    root: { string: number; fret: number };
    /** What the root's circle says: its fret or its note. */
    label: string;
    /** The square to play. Only its string shows until `reveal`. */
    answer: { string: number; fret: number };
    /** The fret the answer would be at with every string a fourth apart. */
    fourths: number;
    /** The root is still to be played. Green is always what to play now: the root, then the string. */
    due: boolean;
    /** Show the answer. */
    reveal: boolean;
  } = $props();

  // Geometry, in viewBox units.
  const LABEL_W = 26;
  const FRET_W = 74;
  const ROW_H = 36;
  const PAD = 2;
  // As much room on the right as the string names take, so the root is dead center.
  const W = 2 * LABEL_W + (2 * REACH + 1) * FRET_W;
  const SINGLE = new Set([3, 5, 7, 9, 15, 17, 19, 21]);
  const DOUBLE = 12;

  let target = $derived(answer.string);
  let N = $derived(tuning.length);
  let names = $derived(stringNames(tuning));
  let neckH = $derived(N * ROW_H);
  let lo = $derived(Math.max(0, root.fret - REACH));
  let hi = $derived(root.fret + REACH);
  let frets = $derived(Array.from({ length: hi - lo + 1 }, (_, i) => lo + i));
  /** Left edge of a fret's column. */
  const fx = (f: number) => LABEL_W + (f - root.fret + REACH) * FRET_W;
  /** Middle of a string's row. */
  const sy = (s: number) => PAD + (s - 0.5) * ROW_H;
  /** The neck's left edge: the nut when it shows, open strings being off the neck. */
  let neckX = $derived(fx(Math.max(1, lo)));
  /** Double dots sit a third of the way in from each edge. */
  let inset = $derived(Math.max(1, Math.floor(N / 3)) * ROW_H);
</script>

<svg
  viewBox={`0 0 ${W} ${neckH + 2 * PAD}`}
  role="img"
  aria-label={due
    ? reveal
      ? ai(`play ${label} on ${names[root.string - 1]} string, then fret ${answer.fret} on ${names[target - 1]} string`)
      : ai(`play ${label} on ${names[root.string - 1]} string, then on ${names[target - 1]} string`)
    : reveal
      ? ai(`${label} on ${names[root.string - 1]} string, answer: fret ${answer.fret} on ${names[target - 1]} string`)
      : ai(`${label} on ${names[root.string - 1]} string, play on ${names[target - 1]} string`)}
  data-root={`${root.string}:${root.fret}`}
  data-target={target}
>
  <rect x={neckX} y={PAD} width={fx(hi) + FRET_W - neckX} height={neckH} class="neck" />
  <rect x={fx(lo)} y={sy(target) - ROW_H / 2} width={fx(hi) + FRET_W - fx(lo)} height={ROW_H} class="target-row" class:next={due} />
  {#if due}<rect x={fx(root.fret)} y={sy(root.string) - ROW_H / 2} width={FRET_W} height={ROW_H} class="target-row" />{/if}
  {#each frets as f}
    {#if SINGLE.has(f)}
      <circle cx={fx(f) + FRET_W / 2} cy={PAD + neckH / 2} r="6" class="inlay" />
    {:else if f === DOUBLE}
      <circle cx={fx(f) + FRET_W / 2} cy={PAD + inset} r="6" class="inlay" />
      <circle cx={fx(f) + FRET_W / 2} cy={PAD + neckH - inset} r="6" class="inlay" />
    {/if}
    {#if f > 0}<line x1={fx(f) + FRET_W} x2={fx(f) + FRET_W} y1={PAD} y2={PAD + neckH} class="wire" />{/if}
  {/each}
  {#each names as name, i}
    {@const s = i + 1}
    <line
      x1={fx(lo)}
      x2={fx(hi) + FRET_W}
      y1={sy(s)}
      y2={sy(s)}
      class="string"
      class:target={s === target}
      class:next={due}
      stroke-width={0.9 + (64 - pitchAt(s, 0, tuning)) * 0.0625 + (s === target ? 2 : 0)}
    />
    <text x={fx(lo) - 13} y={sy(s) + 4.5} class="sname" class:target={s === target} class:next={due}>{name}</text>
  {/each}
  {#if lo === 0}<rect x={fx(1) - 3} y={PAD} width="6" height={neckH} class="nut" />{/if}
  <circle cx={fx(root.fret) + FRET_W / 2} cy={sy(root.string)} r="16.5" class="root" class:due />
  <text x={fx(root.fret) + FRET_W / 2} y={sy(root.string) + 5.5} class="root-label">{label}</text>
  {#if reveal}
    {#if fourths !== answer.fret && fourths >= 0}
      <circle cx={fx(fourths) + FRET_W / 2} cy={sy(target)} r="15.5" class="fourths" class:next={due} data-fret={fourths} />
    {/if}
    <circle cx={fx(answer.fret) + FRET_W / 2} cy={sy(target)} r="16.5" class="answer" class:next={due} data-fret={answer.fret} />
  {/if}
</svg>

<style>
  svg {
    display: block;
    width: 100%;
    height: auto;
  }
  .neck {
    fill: var(--surface-2);
  }
  /* Plainer than on the Fretboard page: here the frets are counted. */
  .inlay {
    fill: color-mix(in oklab, var(--faint-color) 70%, var(--surface-2));
  }
  .wire {
    stroke: color-mix(in oklab, var(--faint-color) 45%, var(--surface-2));
    stroke-width: 2;
  }
  .nut {
    fill: var(--sub-color);
  }
  .string {
    stroke: var(--faint-color);
  }
  .string.target {
    stroke: var(--main-color);
  }
  .target-row {
    fill: var(--accent-soft);
  }
  /* Up next, after the root. */
  .string.target.next {
    stroke: var(--text-color);
  }
  .target-row.next {
    fill: color-mix(in srgb, var(--text-color) 14%, transparent);
  }
  .answer {
    fill: var(--main-color);
  }
  .answer.next {
    fill: var(--text-color);
  }
  .fourths {
    fill: var(--surface-2);
    stroke: var(--main-color);
    stroke-width: 3;
    stroke-linecap: round;
    stroke-dasharray: 0.1 6.4;
  }
  .fourths.next {
    stroke: var(--text-color);
  }
  .sname {
    fill: var(--ink-3);
    font-size: 13px;
    font-weight: 700;
    text-anchor: middle;
  }
  .sname.target {
    fill: var(--main-color);
  }
  .sname.target.next {
    fill: var(--text-color);
  }
  .root {
    fill: var(--text-color);
  }
  .root.due {
    fill: var(--main-color);
  }
  .root-label {
    fill: var(--bg-color);
    font-size: 16px;
    font-weight: 700;
    text-anchor: middle;
  }
</style>
