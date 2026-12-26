<script lang="ts">
  // Speed over time, one line per box played: the mean of its squares' averages
  // over their newest 30 tries, after each day or session. The lines are quiet
  // until one is hovered: it lights up, shaded from its slowest square to its
  // fastest, and shows its numbers. Clicking it selects it, swapping its shading
  // for a thin line per square, which can then be hovered (here or on the board).
  // While a box is selected, only its own lines can be hovered: the hovered one
  // shows whole and the rest fade.
  // Always speed, whatever the board above is colored by.
  import { ai } from '../../../shared/ai';
  import { labelNames, pitchAt, type FretBox } from '../../../shared/fretboard';
  import { mod12 } from '../../../shared/theory';
  import type { FretTally, TallyBy } from '../../../shared/types';
  import { boxTrends, bucketOf, tallyValue, tallyWhen, type BoxStats } from '../lib/fretTrend';
  import { H, W, scales, trendSlots, under } from '../lib/trendPlot';
  import BoxTip from './BoxTip.svelte';
  import TrendAxes from './TrendAxes.svelte';

  let {
    tallies,
    before,
    by,
    tuning,
    hovered = null,
    hoveredSquare = null,
    selected = null,
    onSelect = () => {},
    onHover = () => {},
    onHoverSquare = () => {},
  }: {
    tallies: FretTally[];
    /** How each square stood in each box when the range began. */
    before: FretTally[];
    by: TallyBy;
    tuning: readonly number[];
    /** The box under the pointer on the board (see boxKey): its line shows as hovered. */
    hovered?: string | null;
    /** The square under the pointer on the board: its line shows as hovered if it is in the selected box. */
    hoveredSquare?: { string: number; fret: number } | null;
    /** The box selected, here or on the board (see boxKey): its squares' lines show. */
    selected?: string | null;
    /** A line was clicked (its box), or the chart away from any line (null). */
    onSelect?: (box: FretBox | null) => void;
    /** The line under the pointer here changed (its box, or null). */
    onHover?: (box: FretBox | null) => void;
    /** The selected box's square under the pointer here changed (or null). */
    onHoverSquare?: (c: { string: number; fret: number } | null) => void;
  } = $props();

  let sessions = $derived(by === 'session');

  /** A square after one day or session: t is its place along the bottom (see trendSlots), not a time. */
  type SquarePoint = { t: number; v: number; d: FretTally };
  type BoxPoint = BoxStats & { t: number };
  type BoxLine = { key: string; box: FretBox; points: BoxPoint[]; squares: SquarePoint[][] };

  let slots = $derived(trendSlots(tallies));
  let boxes = $derived.by((): BoxLine[] => {
    const slotOf = new Map(slots.map((s, i) => [s.key, i]));
    const place = (d: FretTally) => slotOf.get(bucketOf(d))!;
    return boxTrends(tallies, before, 'speed', sessions).map((b) => ({
      ...b,
      points: b.points.map((p) => ({ ...p, t: place(p.first) })),
      squares: b.squares
        .map((l) =>
          l.flatMap((d) => {
            const v = tallyValue(d, 'speed');
            return v == null ? [] : [{ t: place(d), v, d }];
          }),
        )
        .filter((l) => l.length),
    }));
  });

  let scale = $derived(scales(slots.length, Math.max(0, ...boxes.flatMap((b) => b.points.map((p) => p.hi)))));
  let { x, y, path, band } = $derived(scale);

  /**
   * The box line under the pointer and its point, or the point of a selected box's square.
   * Raw, so they stay the very objects in `boxes` (a proxy would never be === to them).
   */
  type Over = { box: BoxLine | null; point: BoxPoint | null; square: SquarePoint | null };
  const NOTHING: Over = { box: null, point: null, square: null };
  let over = $state.raw<Over>(NOTHING);
  let selBox = $derived(boxes.find((b) => b.key === selected) ?? null);
  // Other data can load under a pointer at rest: a line of the old data no longer counts.
  let hoverBox = $derived(over.box && boxes.includes(over.box) ? over.box : null);
  let hoverPoint = $derived(hoverBox && over.point);
  let hoverSquare = $derived(over.square && selBox?.squares.some((l) => l.includes(over.square!)) ? over.square : null);
  /** The line drawn as hovered: the one under the pointer here, else the one under it on the board. */
  let litBox = $derived(hoverBox ?? boxes.find((b) => b.key === hovered) ?? null);
  /** The newest point of the line that stands out, its value beside it. */
  let endPoint = $derived((litBox ?? selBox)?.points.at(-1) ?? null);
  /** The point whose numbers show: the one under the pointer, or the newest of the line lit from the board. */
  let tipPoint = $derived(hoverBox ? hoverPoint : !hoverSquare && litBox ? litBox.points[litBox.points.length - 1] : null);
  /** The selected box's square line lit: the one under the pointer here, else the one under it on the board. */
  let litSquareLine = $derived.by(() => {
    if (!selBox) return null;
    if (hoverSquare) return selBox.squares.find((l) => l.includes(hoverSquare!)) ?? null;
    if (hoverBox || !hoveredSquare) return null;
    const { string, fret } = hoveredSquare;
    return selBox.squares.find((l) => l[0].d.string === string && l[0].d.fret === fret) ?? null;
  });
  /** The square point whose numbers show: the one under the pointer, or the newest of the line lit from the board. */
  let squareTip = $derived(hoverSquare ?? litSquareLine?.at(-1) ?? null);
  /** A box is selected and some line is lit: the selected box's lines not lit fade. */
  let fadeSquares = $derived(!!selBox && !!(litSquareLine || litBox));
  let fadeMean = $derived(!!selBox && !!(litSquareLine || (litBox && litBox !== selBox)));

  function onMove(e: MouseEvent) {
    const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const py = ((e.clientY - r.top) / r.height) * H;
    const dist = (p: { t: number; v: number }) => Math.hypot(x(p.t) - px, y(p.v) - py);
    const best = under<BoxPoint, SquarePoint, BoxLine>(boxes, selBox, dist) ?? NOTHING;
    const { box, square } = best;
    if (box !== over.box) onHover(box?.box ?? null);
    if (square?.d !== over.square?.d) onHoverSquare(square ? { string: square.d.string, fret: square.d.fret } : null);
    over = best;
  }

  /** Select the line clicked; clicking it again, or away from every line, lets it go. */
  function onClick(e: MouseEvent) {
    onMove(e); // what is under the pointer now
    if (hoverSquare) return;
    onSelect(hoverBox && hoverBox !== selBox ? hoverBox.box : null);
  }

  function leave() {
    if (over.box) onHover(null);
    if (over.square) onHoverSquare(null);
    over = NOTHING;
  }

  const squareName = (d: FretTally) => {
    const midi = pitchAt(d.string, d.fret, tuning);
    return `${labelNames(mod12(midi), 'all').join('/')} (${Math.floor(midi / 12) - 1})`;
  };
  /** The tip sits in a strip above the plot, over its point, kept within the chart. */
  let chartW = $state(0);
  let tipW = $state(0);
  const tipLeft = (t: number) => {
    const half = tipW / 2;
    return `${Math.min(Math.max((x(t) / W) * chartW, half), Math.max(half, chartW - half))}px`;
  };
</script>

{#if boxes.length}
  <div class="chart" bind:clientWidth={chartW}>
    <!-- Clicking a line is a pointer shortcut; the board picks boxes the same way. -->
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={sessions ? 'Notes per minute per box, per session' : 'Notes per minute per box, per day'}
      onpointermove={onMove}
      onpointerleave={leave}
      onclick={onClick}
      class:pointing={hoverBox}
      data-picks
    >
      <TrendAxes {slots} {scale} />
      <!-- The lit line last, over the others. -->
      {#each litBox ? [...boxes.filter((b) => b !== litBox), litBox] : boxes as b (b.key)}
        {#if b !== selBox}
          <g class="box" class:lit={b === litBox} class:dim={(selBox || litBox) && b !== litBox}>
            {#if b.points.length > 1}
              {#if b === litBox}<path class="band" d={band(b.points)} />{/if}
              <path class="mean" d={path(b.points)} />
            {:else if b === litBox}
              <line class="band-bar" x1={x(b.points[0].t)} x2={x(b.points[0].t)} y1={y(b.points[0].lo)} y2={y(b.points[0].hi)} />
            {/if}
            {#if sessions || b.points.length === 1}
              {#each b.points as p}
                <circle class="mean-dot" cx={x(p.t)} cy={y(p.v)} r="2" />
              {/each}
            {/if}
          </g>
        {/if}
      {/each}
      {#if tipPoint && litBox && litBox !== selBox}
        <circle class="mean-dot on" cx={x(tipPoint.t)} cy={y(tipPoint.v)} r="4" />
      {/if}
      {#if selBox}
        <g class="squares" class:faded={fadeSquares}>
          {#each selBox.squares as line}
            {#if line.length > 1}
              <path class="square" d={path(line)} />
            {/if}
            {#if sessions || line.length === 1}
              {#each line as p}
                <circle class="square-dot" cx={x(p.t)} cy={y(p.v)} r="1.4" />
              {/each}
            {/if}
          {/each}
        </g>
        <g class="sel-mean" class:faded={fadeMean}>
          {#if selBox.points.length > 1}<path class="mean on" d={path(selBox.points)} />{/if}
          {#each selBox.points as p}
            <circle class="mean-dot on" cx={x(p.t)} cy={y(p.v)} r={p === tipPoint ? 4 : 2.5} />
          {/each}
        </g>
        {#if litSquareLine}
          {#if litSquareLine.length > 1}<path class="square on" d={path(litSquareLine)} />{/if}
          {#each litSquareLine as p}
            <circle class="square-dot on" cx={x(p.t)} cy={y(p.v)} r={p === squareTip ? 3 : 1.8} />
          {/each}
        {/if}
      {/if}
      {#if endPoint}<text class="end" x={x(endPoint.t) + 8} y={y(endPoint.v) + 4}>{Math.round(endPoint.v)}</text>{/if}
    </svg>
    {#if litBox && tipPoint}
      <div class="tip" style:left={tipLeft(tipPoint.t)} bind:clientWidth={tipW}>
        <BoxTip box={litBox.box} stats={tipPoint} colorBy="speed" />
      </div>
    {:else if squareTip}
      <div class="tip" style:left={tipLeft(squareTip.t)} bind:clientWidth={tipW}>
        <strong>{squareName(squareTip.d)}</strong>
        <span class="muted">{ai(`String ${squareTip.d.string} · fret ${squareTip.d.fret}`)}</span>
        <span class="num"
          >{Math.round(squareTip.v)} notes/min · {squareTip.d.n}
          {squareTip.d.n === 1 ? 'try' : 'tries'}</span
        >
        <span class="muted num">{tallyWhen(squareTip.d, sessions)}</span>
      </div>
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
  .box {
    transition: opacity 0.125s;
  }
  .box.dim {
    opacity: 0.3;
  }
  .box.lit .mean {
    stroke: var(--accent);
    stroke-width: 3;
  }
  .box.lit .mean-dot {
    fill: var(--accent);
    r: 3;
  }
  .pointing {
    cursor: pointer;
  }
  /* From the box's slowest square to its fastest. */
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
  .sel-mean {
    transition: opacity 0.125s;
  }
  .squares.faded,
  .sel-mean.faded {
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
