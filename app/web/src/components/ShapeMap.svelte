<script lang="ts">
  // Every interval shape at its place around the root, on a neck with no
  // position of its own: strings up and down, frets left and right, high string
  // on top. Colored by each shape's stats like the Fretboard's squares. As drawn
  // on strings a fourth apart: across guitar's G-B pair a shape is a fret off.
  // A shape with several `names` (#4 and b5) is cut along slanted lines, a part
  // for each, like the Fretboard's black keys; on a narrow map, into rows.
  import { ai } from '../../../shared/ai';
  import { FILL_TRIES, type CellStats } from '../../../shared/fretboard';
  import { ALL_SHAPES, REACH, askKey, shapeKey } from '../../../shared/intervals';
  import type { ColorBy } from '../../../shared/types';
  import { asShown } from '../../../shared/theory';
  import { FAINT_OPACITY, acc, heatPos, npm } from '../lib/heat';
  import { NO_TRIES } from '../lib/labels';
  import { synced } from '../lib/settings.svelte';
  import { activeTheme, heatFill } from '../lib/themes';

  let {
    stats,
    names,
    colorBy,
    selected,
    kept,
    onHover,
    onClick,
  }: {
    /** Each played shape's stats, by shapeKey, or by askKey for a shape in `names`. */
    stats: ReadonlyMap<string, CellStats>;
    /** The intervals with stats of their own, for each shape that has them, by shapeKey. */
    names: ReadonlyMap<string, readonly string[]>;
    colorBy: ColorBy;
    /** The outlined shape's key (as in `stats`). */
    selected: string | null;
    /** It is selected, and outlined strongly; otherwise the outline is a faint preview, as on the Fretboard. */
    kept: boolean;
    /** The shape under the pointer (null: none). */
    onHover: (key: string | null) => void;
    /** The shape clicked (null: a click off every shape). */
    onClick: (key: string | null) => void;
  } = $props();

  const SPAN = 2; // strings either side of the root
  const COLUMNS = 2 * REACH + 1;
  const ROWS = 2 * SPAN + 1;
  const offsets = Array.from({ length: COLUMNS }, (_, i) => i - REACH);
  const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

  let theme = $derived(activeTheme(synced.settings));
  let cells = $derived(
    ALL_SHAPES.map((shape) => {
      const place = shapeKey(shape.strings, shape.frets);
      const asked = names.get(place);
      const parts = (asked ?? [shape.name]).map((name) => {
        const key = asked ? askKey(name, [shape.strings, shape.frets]) : place;
        const st = stats.get(key);
        const p = heatPos(st, colorBy);
        const heat = p == null ? null : heatFill(theme, p);
        const faint = !!st && st.n < FILL_TRIES;
        return { ...shape, name, key, st, faint, fill: heat?.fill, dark: !!heat && !faint && heat.bgInk };
      });
      return { ...shape, place, parts };
    }),
  );
  type Part = (typeof cells)[number]['parts'][number];

  /** How far a cut leans from top to bottom, as a share of the square's width, by number of parts. */
  const LEAN: Record<number, number> = { 2: 0.5, 3: 0.1 };
  /**
   * Part `i` of `n`: its outline, and the middle of each line of text, in percent
   * of the square. As on the Fretboard, the last part has its name at the
   * bottom, so the numbers of the outer parts sit in their wide ends.
   */
  function cut(i: number, n: number) {
    const lean = LEAN[n] ?? 0;
    const edge = (k: number, y: number) => (k === 0 ? 0 : k === n ? 100 : 100 * (k / n + (y / 100 - 0.5) * lean));
    const line = (y: number) => `left:${((edge(i, y) + edge(i + 1, y)) / 2).toFixed(1)}%;top:${y}%`;
    const [name, time, err] = i === n - 1 ? [83, 47, 18] : [17, 53, 82];
    return {
      points: [[edge(i, 0), 0], [edge(i + 1, 0), 0], [edge(i + 1, 100), 100], [edge(i, 100), 100]],
      name: line(name),
      time: line(time),
      err: line(err),
    };
  }

  /** The shape at the pointer: its square reaches to the next one, so there is none to lose in the gaps. */
  function keyAt(e: MouseEvent): string | null {
    const hit = (e.target as Element).closest<HTMLElement>('[data-shape]');
    if (hit) return hit.dataset.shape!;
    const r = (e.currentTarget as Element).getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * COLUMNS;
    const frets = Math.floor(x) - REACH;
    const strings = SPAN - Math.floor(((e.clientY - r.top) / r.height) * ROWS);
    const parts = cells.find((c) => c.strings === strings && c.frets === frets)?.parts;
    return parts?.[Math.floor((x % 1) * parts.length)]?.key ?? null;
  }
</script>

{#snippet square(c: Part, i: number, n: number)}
  {@const at = n > 1 ? cut(i, n) : null}
  <button
    class="cell"
    class:part={at}
    class:played={c.st}
    class:dark={c.dark}
    class:selected={c.key === selected}
    class:kept
    style:grid-column={at ? undefined : c.frets + REACH + 1}
    style:grid-row={at ? undefined : SPAN - c.strings + 1}
    style:--cut={at ? `polygon(${at.points.map(([x, y]) => `${x}% ${y}%`).join(', ')})` : undefined}
    style:--row={at ? i : undefined}
    style:--rows={at ? n : undefined}
    aria-pressed={kept && c.key === selected}
    aria-label={ai(
      `${asShown(c.name)}, string ${signed(c.strings)}, fret ${signed(c.frets)}: ${c.st ? `${npm(c.st.meanMs)} notes/min, ${acc(c.st.errorRate)}` : NO_TRIES}`,
    )}
    data-shape={c.key}
  >
    {#if c.fill}<span class="fill" style:background-color={c.fill} style:opacity={c.faint ? FAINT_OPACITY : 1}></span>{/if}
    {#if at}
      <svg class="ring" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polygon points={at.points.join(' ')} /></svg>
    {/if}
    <span class="name" style={at?.name}>{asShown(c.name)}</span>
    {#if c.st}
      <span class="time" style={at?.time}>{npm(c.st.meanMs)}</span>
      <span class="err" style={at?.err}>{acc(c.st.errorRate)}</span>
    {/if}
  </button>
{/snippet}

<div class="map by-{colorBy}">
  <div class="neck">
    <svg viewBox="0 0 {COLUMNS} {ROWS}" preserveAspectRatio="none" aria-hidden="true">
      {#each offsets.slice(1) as _, i}<line x1={i + 1} x2={i + 1} y1="0" y2={ROWS} class="wire" />{/each}
      {#each { length: ROWS } as _, i}<line x1="0" x2={COLUMNS} y1={i + 0.5} y2={i + 0.5} class="string" />{/each}
    </svg>
    <!-- The squares are buttons: this hears their clicks, from the keyboard too, and those between them. -->
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div
      class="grid"
      data-picks
      onpointermove={(e) => onHover(keyAt(e))}
      onpointerleave={() => onHover(null)}
      onclick={(e) => onClick(keyAt(e))}
      style:grid-template-columns="repeat({COLUMNS}, minmax(0, 1fr))"
      style:grid-template-rows="repeat({ROWS}, 1fr)"
    >
      {#each cells as c (c.place)}
        {#if c.parts.length > 1}
          <div class="split" style:--n={c.parts.length} style:grid-column={c.frets + REACH + 1} style:grid-row={SPAN - c.strings + 1}>
            {#each c.parts as p, i (p.key)}{@render square(p, i, c.parts.length)}{/each}
          </div>
        {:else}
          {@render square(c.parts[0], 0, 1)}
        {/if}
      {/each}
      <span class="root" style:grid-column={REACH + 1} style:grid-row={SPAN + 1}>R</span>
    </div>
  </div>
  <div class="offsets num" style:grid-template-columns="repeat({COLUMNS}, minmax(0, 1fr))" aria-hidden="true">
    {#each offsets as f}<span>{f === 0 ? ai('fret') : signed(f)}</span>{/each}
  </div>
</div>

<style>
  .map {
    container: shape-map / inline-size;
  }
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
    cursor: pointer;
    /* The selected shape's outline: faint until it is kept, as on the Fretboard. */
    --pick: color-mix(in oklab, var(--accent) 55%, var(--bg-color));
  }
  .cell.kept {
    --pick: var(--accent);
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
  .cell.selected,
  .cell.selected:hover {
    outline: 3px solid var(--pick);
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
  .split {
    position: relative;
    container-type: inline-size;
    margin: 4px;
    min-width: 0;
    overflow: hidden;
    border-radius: 5px;
    background: var(--surface-2);
  }
  /* Each part spans the whole square, cut to its outline. */
  .split .cell.part {
    position: absolute;
    inset: 0;
    margin: 0;
    border: 0;
    border-radius: 0;
    outline: none;
    box-shadow: none;
    clip-path: var(--cut);
  }
  .part .fill {
    inset: 0;
  }
  .part .name,
  .part .time,
  .part .err {
    position: absolute;
    transform: translate(-50%, -50%);
  }
  /* Sized to the square, so the lines fit between the cuts. */
  .part .name {
    font-size: min(1.05rem, calc(33cqw / var(--n)));
  }
  .part .time {
    font-size: min(0.9rem, calc(36cqw / var(--n)));
  }
  .part .err {
    font-size: min(0.75rem, calc(32cqw / var(--n)));
  }
  /* The same line as between two squares, and the outlines a whole square gets; the outer half is cut off. */
  .ring {
    pointer-events: none;
  }
  .ring polygon {
    vector-effect: non-scaling-stroke;
    fill: none;
    stroke: var(--surface-2);
    stroke-width: 2;
  }
  .part:focus-visible .ring polygon {
    stroke: var(--text-color);
    stroke-width: 6;
  }
  .part.selected .ring polygon {
    stroke: var(--pick);
    stroke-width: 6;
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
  /* Too narrow for slanted parts: a row each, with only the number the color shows. */
  @container shape-map (max-width: 40rem) {
    .split .cell.part {
      inset: calc(100% * var(--row) / var(--rows)) 0 auto;
      height: calc(100% / var(--rows));
      flex-direction: row;
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      gap: 0 0.25rem;
      clip-path: none;
    }
    .part .name,
    .part .time,
    .part .err {
      position: relative;
      inset: auto !important;
      transform: none;
      font-size: 0.7rem;
    }
    .by-speed .part .err,
    .by-accuracy .part .time,
    .ring {
      display: none;
    }
    .split .cell.part:focus-visible {
      outline: 3px solid var(--text-color);
      outline-offset: -3px;
    }
    .split .cell.part.selected {
      outline: 3px solid var(--pick);
      outline-offset: -3px;
    }
  }
  @media (max-width: 640px) {
    .split,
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
