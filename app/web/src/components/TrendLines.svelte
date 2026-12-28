<script module lang="ts">
  /** A place on a line: t is its place along the bottom (see trendSlots), not a time. */
  export type TrendPoint = { t: number; v: number };
  /** One line, shaded from `lo` to `hi` while lit, and the thin lines (`squares`) it shows while selected. */
  export type TrendLine = { key: string; points: (TrendPoint & { lo: number; hi: number })[]; squares: TrendPoint[][] };
</script>

<script lang="ts" generics="L extends TrendLine">
  // The Stats page's chart of many lines over time: a box each (Fretboard) or an
  // interval shape each (Intervals). The lines are quiet until one is hovered: it
  // lights up, shaded, and shows its numbers. Clicking it selects it, swapping
  // its shading for its thin lines, which can then be hovered (here or on the
  // board). While a line is selected, only it and its thin lines can be hovered:
  // the hovered one shows whole and the rest fade.
  import type { Snippet } from 'svelte';
  import { H, W, scales, under, type Slot } from '../lib/trendPlot';
  import TrendAxes from './TrendAxes.svelte';

  type Point = L['points'][number];
  type Square = L['squares'][number][number];

  let {
    lines,
    slots,
    dots,
    label,
    hovered = null,
    hoveredSquare = null,
    selected = null,
    onSelect,
    onHover,
    onHoverSquare = () => {},
    tip,
    squareTip,
  }: {
    lines: L[];
    slots: readonly Slot[];
    /** Mark every point, not just those of a line with only one. */
    dots: boolean;
    /** What the chart shows, for screen readers. */
    label: string;
    /** The key of the line under the pointer on the board: it shows as hovered. */
    hovered?: string | null;
    /** Picks out the selected line's thin line under the pointer on the board: it shows as hovered. */
    hoveredSquare?: ((line: Square[]) => boolean) | null;
    /** The key of the line selected, here or on the board. */
    selected?: string | null;
    /** A line was clicked, or the chart away from any line (null). */
    onSelect: (line: L | null) => void;
    /** The line under the pointer here changed (or null). */
    onHover: (line: L | null) => void;
    /** The selected line's thin line under the pointer here changed (its nearest point, or null). */
    onHoverSquare?: (point: Square | null) => void;
    /** What the tooltip says about a line's point, and about a thin line's. */
    tip: Snippet<[L, Point]>;
    squareTip?: Snippet<[Square]>;
  } = $props();

  let scale = $derived(scales(slots.length, Math.max(0, ...lines.flatMap((l) => l.points.map((p) => p.hi)))));
  let { x, y, path, band } = $derived(scale);

  /**
   * The line under the pointer and its point, or the point of one of the selected line's thin lines.
   * Raw, so they stay the very objects in `lines` (a proxy would never be === to them).
   */
  type Over = { box: L | null; point: Point | null; square: Square | null };
  const NOTHING: Over = { box: null, point: null, square: null };
  let over = $state.raw<Over>(NOTHING);
  let selLine = $derived(lines.find((l) => l.key === selected) ?? null);
  // Other data can load under a pointer at rest: a line of the old data no longer counts.
  let hoverLine = $derived(over.box && lines.includes(over.box) ? over.box : null);
  let hoverPoint = $derived(hoverLine && over.point);
  let hoverSquare = $derived(over.square && selLine?.squares.some((l) => l.includes(over.square!)) ? over.square : null);
  /** The line drawn as hovered: the one under the pointer here, else the one under it on the board. */
  let litLine = $derived(hoverLine ?? lines.find((l) => l.key === hovered) ?? null);
  /** The newest point of the line that stands out, its value beside it. */
  let endPoint = $derived((litLine ?? selLine)?.points.at(-1) ?? null);
  /** The point whose numbers show: the one under the pointer, or the newest of the line lit from the board. */
  let tipPoint = $derived<Point | null>(hoverLine ? hoverPoint : !hoverSquare && litLine ? litLine.points[litLine.points.length - 1] : null);
  /** The selected line's thin line lit: the one under the pointer here, else the one under it on the board. */
  let litSquares = $derived.by(() => {
    if (!selLine) return null;
    if (hoverSquare) return selLine.squares.find((l) => l.includes(hoverSquare!)) ?? null;
    if (hoverLine || !hoveredSquare) return null;
    return selLine.squares.find(hoveredSquare) ?? null;
  });
  /** The thin line's point whose numbers show: the one under the pointer, or the newest of the line lit from the board. */
  let squarePoint = $derived<Square | null>(hoverSquare ?? litSquares?.at(-1) ?? null);
  /** A line is selected and some line is lit: the selected one's lines not lit fade. */
  let fadeSquares = $derived(!!selLine && !!(litSquares || litLine));
  let fadeLine = $derived(!!selLine && !!(litSquares || (litLine && litLine !== selLine)));

  function onMove(e: MouseEvent) {
    const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const py = ((e.clientY - r.top) / r.height) * H;
    const dist = (p: TrendPoint) => Math.hypot(x(p.t) - px, y(p.v) - py);
    const best: Over = under<Point, Square, L>(lines, selLine, dist) ?? NOTHING;
    if (best.box !== over.box) onHover(best.box);
    if (best.square !== over.square) onHoverSquare(best.square);
    over = best;
  }

  /** Select the line clicked; clicking it again, or away from every line, lets it go. */
  function onClick(e: MouseEvent) {
    onMove(e); // what is under the pointer now
    if (hoverSquare) return;
    onSelect(hoverLine !== selLine ? hoverLine : null);
  }

  function leave() {
    if (over.box) onHover(null);
    if (over.square) onHoverSquare(null);
    over = NOTHING;
  }

  /** The tip sits in a strip above the plot, over its point, kept within the chart. */
  let chartW = $state(0);
  let tipW = $state(0);
  const tipLeft = (t: number) => {
    const half = tipW / 2;
    return `${Math.min(Math.max((x(t) / W) * chartW, half), Math.max(half, chartW - half))}px`;
  };
</script>

{#if lines.length}
  <div class="chart" bind:clientWidth={chartW}>
    <!-- Clicking a line is a pointer shortcut; the board picks them the same way. -->
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={label}
      onpointermove={onMove}
      onpointerleave={leave}
      onclick={onClick}
      class:pointing={hoverLine}
      data-picks
    >
      <TrendAxes {slots} {scale} />
      <!-- The lit line last, over the others. -->
      {#each litLine ? [...lines.filter((l) => l !== litLine), litLine] : lines as l (l.key)}
        {#if l !== selLine}
          <g class="line" class:lit={l === litLine} class:dim={(selLine || litLine) && l !== litLine}>
            {#if l.points.length > 1}
              {#if l === litLine}<path class="band" d={band(l.points)} />{/if}
              <path class="mean" d={path(l.points)} />
            {:else if l === litLine}
              <line class="band-bar" x1={x(l.points[0].t)} x2={x(l.points[0].t)} y1={y(l.points[0].lo)} y2={y(l.points[0].hi)} />
            {/if}
            {#if dots || l.points.length === 1}
              {#each l.points as p}
                <circle class="mean-dot" cx={x(p.t)} cy={y(p.v)} r="2" />
              {/each}
            {/if}
          </g>
        {/if}
      {/each}
      {#if tipPoint && litLine && litLine !== selLine}
        <circle class="mean-dot on" cx={x(tipPoint.t)} cy={y(tipPoint.v)} r="4" />
      {/if}
      {#if selLine}
        <g class="squares" class:faded={fadeSquares}>
          {#each selLine.squares as thin}
            {#if thin.length > 1}
              <path class="square" d={path(thin)} />
            {/if}
            {#if dots || thin.length === 1}
              {#each thin as p}
                <circle class="square-dot" cx={x(p.t)} cy={y(p.v)} r="1.4" />
              {/each}
            {/if}
          {/each}
        </g>
        <g class="sel-line" class:faded={fadeLine}>
          {#if selLine.points.length > 1}<path class="mean on" d={path(selLine.points)} />{/if}
          {#each selLine.points as p}
            <circle class="mean-dot on" cx={x(p.t)} cy={y(p.v)} r={p === tipPoint ? 4 : 2.5} />
          {/each}
        </g>
        {#if litSquares}
          {#if litSquares.length > 1}<path class="square on" d={path(litSquares)} />{/if}
          {#each litSquares as p}
            <circle class="square-dot on" cx={x(p.t)} cy={y(p.v)} r={p === squarePoint ? 3 : 1.8} />
          {/each}
        {/if}
      {/if}
      {#if endPoint}<text class="end" x={x(endPoint.t) + 8} y={y(endPoint.v) + 4}>{Math.round(endPoint.v)}</text>{/if}
    </svg>
    {#if litLine && tipPoint}
      <div class="tip" style:left={tipLeft(tipPoint.t)} bind:clientWidth={tipW}>{@render tip(litLine, tipPoint)}</div>
    {:else if squarePoint}
      <div class="tip" style:left={tipLeft(squarePoint.t)} bind:clientWidth={tipW}>{@render squareTip?.(squarePoint)}</div>
    {/if}
  </div>
{/if}

<style>
  /* The top strip holds the tip, so it never covers a line. */
  .chart {
    --quiet: color-mix(in oklab, var(--sub-color) 45%, var(--bg-color));
    position: relative;
    padding-top: 1.9rem;
  }
  svg {
    width: 100%;
    height: auto;
    display: block;
    touch-action: none;
  }
  .line {
    transition: opacity 0.125s;
  }
  .line.dim {
    opacity: 0.3;
  }
  .line.lit .mean {
    stroke: var(--accent);
    stroke-width: 3;
  }
  .line.lit .mean-dot {
    fill: var(--accent);
    r: 3;
  }
  .pointing {
    cursor: pointer;
  }
  /* From each point's `lo` to its `hi`. */
  .band {
    fill: var(--accent);
    fill-opacity: 0.16;
    stroke: none;
  }
  .band-bar {
    stroke: var(--accent);
    stroke-opacity: 0.25;
    stroke-width: 4;
    vector-effect: non-scaling-stroke;
  }
  .mean {
    fill: none;
    stroke: var(--quiet);
    stroke-width: 1.5;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
  }
  .mean.on {
    stroke: var(--accent);
    stroke-width: 3;
  }
  .mean-dot {
    fill: var(--quiet);
  }
  .mean-dot.on {
    fill: var(--accent);
  }
  .end {
    fill: var(--text-color);
    font-size: 11px;
  }
  .squares,
  .sel-line {
    transition: opacity 0.125s;
  }
  .squares.faded,
  .sel-line.faded {
    opacity: 0.3;
  }
  .square {
    fill: none;
    stroke: var(--accent);
    stroke-width: 0.75;
    stroke-opacity: 0.6;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
  }
  .square.on {
    stroke: var(--text-color);
    stroke-opacity: 1;
    stroke-width: 1.5;
  }
  .square-dot {
    fill: var(--accent);
    fill-opacity: 0.6;
  }
  .square-dot.on {
    fill: var(--text-color);
    fill-opacity: 1;
  }
  .tip {
    position: absolute;
    /* Grows upward where it has to wrap (a narrow screen). */
    top: 1.7rem;
    transform: translate(-50%, -100%);
    background: var(--surface-3);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 0.2rem 0.6rem;
    display: flex;
    align-items: baseline;
    gap: 0.6rem;
    font-size: 0.8rem;
    pointer-events: none;
    width: max-content;
    max-width: 100%;
    flex-wrap: wrap;
  }
</style>
