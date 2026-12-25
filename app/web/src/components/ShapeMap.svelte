<script lang="ts">
  // Every interval shape at its place around the root, on a neck with no
  // position of its own: strings up and down, frets left and right, high string
  // on top. Colored by each shape's stats like the Fretboard's squares. As drawn
  // on strings a fourth apart: across guitar's G-B pair a shape is a fret off.
  import { ai } from '../../../shared/ai';
  import { FILL_TRIES, type CellStats } from '../../../shared/fretboard';
  import { ALL_SHAPES, REACH, shapeKey } from '../../../shared/intervals';
  import type { ColorBy } from '../../../shared/types';
  import { FAINT_OPACITY, acc, heatPos, npm } from '../lib/heat';
  import { NO_TRIES } from '../lib/labels';
  import { synced } from '../lib/settings.svelte';
  import { activeTheme, heatFill } from '../lib/themes';

  let {
    stats,
    colorBy,
    selected,
    onSelect,
    onHover,
  }: {
    /** Each played shape's stats, by shapeKey. */
    stats: ReadonlyMap<string, CellStats>;
    colorBy: ColorBy;
    /** The outlined shape's key. */
    selected: string | null;
    onSelect: (key: string) => void;
    onHover: (key: string | null) => void;
  } = $props();

  const SPAN = 2; // strings either side of the root
  const COLUMNS = 2 * REACH + 1;
  const ROWS = 2 * SPAN + 1;
  const offsets = Array.from({ length: COLUMNS }, (_, i) => i - REACH);
  const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

  let theme = $derived(activeTheme(synced.settings));
  let cells = $derived(
    ALL_SHAPES.map((shape) => {
      const key = shapeKey(shape.strings, shape.frets);
      const st = stats.get(key);
      const p = heatPos(st, colorBy);
      const heat = p == null ? null : heatFill(theme, p);
      const faint = !!st && st.n < FILL_TRIES;
      return { ...shape, key, st, faint, fill: heat?.fill, dark: !!heat && !faint && heat.bgInk };
    }),
  );
</script>

<div class="map">
  <div class="neck">
    <svg viewBox="0 0 {COLUMNS} {ROWS}" preserveAspectRatio="none" aria-hidden="true">
      {#each offsets.slice(1) as _, i}<line x1={i + 1} x2={i + 1} y1="0" y2={ROWS} class="wire" />{/each}
      {#each { length: ROWS } as _, i}<line x1="0" x2={COLUMNS} y1={i + 0.5} y2={i + 0.5} class="string" />{/each}
    </svg>
    <div class="grid" style:grid-template-columns="repeat({COLUMNS}, minmax(0, 1fr))" style:grid-template-rows="repeat({ROWS}, 1fr)">
      {#each cells as c (c.key)}
        <button
          class="cell"
          class:played={c.st}
          class:dark={c.dark}
          class:selected={c.key === selected}
          style:grid-column={c.frets + REACH + 1}
          style:grid-row={SPAN - c.strings + 1}
          aria-pressed={c.key === selected}
          aria-label={ai(
            `${c.name}, string ${signed(c.strings)}, fret ${signed(c.frets)}: ${c.st ? `${npm(c.st.meanMs)} notes/min, ${acc(c.st.errorRate)}` : NO_TRIES}`,
          )}
          data-shape={c.key}
          onclick={() => onSelect(c.key)}
          onpointerenter={() => onHover(c.key)}
          onpointerleave={() => onHover(null)}
        >
          {#if c.fill}<span class="fill" style:background-color={c.fill} style:opacity={c.faint ? FAINT_OPACITY : 1}></span>{/if}
          <span class="name">{c.name}</span>
          {#if c.st}
            <span class="time">{npm(c.st.meanMs)}</span>
            <span class="err">{acc(c.st.errorRate)}</span>
          {/if}
        </button>
      {/each}
      <span class="root" style:grid-column={REACH + 1} style:grid-row={SPAN + 1}>R</span>
    </div>
  </div>
  <div class="offsets num" style:grid-template-columns="repeat({COLUMNS}, minmax(0, 1fr))" aria-hidden="true">
    {#each offsets as f}<span>{f === 0 ? ai('fret') : signed(f)}</span>{/each}
  </div>
</div>

<style>
  .neck {
    position: relative;
    background: var(--surface-2);
    border-radius: 6px;
    overflow: hidden;
  }
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  line {
    vector-effect: non-scaling-stroke;
  }
  .wire {
    stroke: color-mix(in oklab, var(--faint-color) 45%, var(--surface-2));
    stroke-width: 2;
  }
  .string {
    stroke: var(--faint-color);
    stroke-width: 1.2;
  }
  .grid {
    position: relative;
    display: grid;
    aspect-ratio: 9 / 4.4;
    min-height: 22.5rem;
    width: 100%;
  }
  .cell,
  .cell:hover,
  .cell[aria-pressed='true'],
  .cell[aria-pressed='true']:hover {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
    margin: 4px;
    padding: 0;
    min-width: 0;
    overflow: hidden;
    line-height: 1.15;
    font-variant-numeric: tabular-nums;
    color: var(--ink-3);
    background: var(--surface-2);
    border: 1px dashed var(--faint-color);
    border-radius: 5px;
  }
  .cell.played {
    color: var(--text-color);
    border-color: transparent;
  }
  .cell.played.dark {
    color: var(--bg-color);
  }
  .cell:not(.played) {
    cursor: default;
  }
  .cell.played:hover {
    outline: 2px solid var(--sub-color);
  }
  .cell.selected,
  .cell.selected:hover {
    outline: 3px solid var(--text-color);
  }
  .fill {
    position: absolute;
    inset: -1px;
    transition:
      background-color 0.15s linear,
      opacity 0.15s linear;
  }
  .name,
  .time,
  .err {
    position: relative;
  }
  .name {
    font-size: 1.15rem;
    font-weight: 700;
  }
  .time {
    font-size: 0.9rem;
  }
  .err {
    font-size: 0.75rem;
  }
  .root {
    place-self: center;
    display: grid;
    place-items: center;
    width: 2.6rem;
    max-width: 90%;
    aspect-ratio: 1;
    border-radius: 50%;
    font-weight: 700;
    color: var(--bg-color);
    background: var(--text-color);
  }
  .offsets {
    display: grid;
    margin-top: 0.4rem;
    text-align: center;
    font-size: 0.75rem;
    color: var(--ink-3);
  }
  @media (max-width: 640px) {
    .cell,
    .cell:hover {
      margin: 2px;
    }
    .name {
      font-size: 0.95rem;
    }
    .time {
      font-size: 0.8rem;
    }
    .err {
      font-size: 0.65rem;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .fill {
      transition: none;
    }
  }
</style>
