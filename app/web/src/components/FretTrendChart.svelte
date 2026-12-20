<script lang="ts">
  // Speed or accuracy over time, one line per box played: the mean of its squares
  // on each day (or in each session, drawn as a dot), shaded from its
  // slowest square to its fastest. Hovering a line picks it out and shows its
  // mean; clicking it selects it, swapping its shading for a thin line per
  // square, which can then be hovered (here or on the board). While a box is
  // selected, the hovered line shows whole and the rest fade. Sessions (or days played) are evenly
  // spaced, dated where each day (week, month) starts, with a line between days.
  import { ai } from '../../../shared/ai';
  import { boxKey, labelNames, pitchAt, type FretBox } from '../../../shared/fretboard';
  import { mod12 } from '../../../shared/theory';
  import type { ColorBy, FretTally, TallyBy } from '../../../shared/types';

  let {
    tallies,
    by,
    colorBy,
    tuning,
    hovered = null,
    hoveredSquare = null,
    selected = null,
    onSelect = () => {},
    onHover = () => {},
    onHoverSquare = () => {},
  }: {
    tallies: FretTally[];
    by: TallyBy;
    colorBy: ColorBy;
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

  const W = 720;
  const H = 260;
  const M = { top: 12, right: 16, bottom: 26, left: 40 };

  /** A tally's value: notes per minute, or the share of tries with no wrong note. */
  const valueOf = (d: FretTally) =>
    colorBy === 'speed' ? (d.timed && d.sumMs > 0 ? (60_000 * d.timed) / d.sumMs : null) : 1 - d.missed / d.n;

  let sessions = $derived(by === 'session');
  const DAY = 86_400_000;
  /** Where a tally sits in time: its day, or the session's first try. */
  const timeOf = (d: FretTally) => (sessions ? d.at : Date.parse(d.day));
  /** The session or day a tally belongs to. */
  const bucketOf = (d: FretTally) => d.session ?? d.day;
  /** A tally's local date, as whole days since 1970. */
  const dayOf = (d: FretTally) => {
    if (!sessions) return Math.round(Date.parse(d.day) / DAY);
    const t = new Date(d.at);
    return Math.round(Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) / DAY);
  };
  /** The day, or the session's date and time. */
  const when = (d: FretTally) =>
    sessions ? new Date(d.at).toLocaleString([], { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : d.day;

  type SquarePoint = { t: number; v: number; d: FretTally };
  /** A box on one day or in one session: its squares' mean, slowest and fastest. */
  type BoxPoint = { t: number; v: number; lo: number; hi: number; n: number; when: string };
  type BoxLine = { key: string; box: FretBox; points: BoxPoint[]; squares: SquarePoint[][] };

  function group<T>(list: T[], keyOf: (x: T) => string): Map<string, T[]> {
    const map = new Map<string, T[]>();
    for (const x of list) {
      const k = keyOf(x);
      const l = map.get(k);
      if (l) l.push(x);
      else map.set(k, [x]);
    }
    return map;
  }

  /** Every session (or day) with a value, oldest first: one evenly spaced place each along the bottom. */
  let slots = $derived.by(() => {
    const first = new Map<string, FretTally>();
    for (const d of tallies) {
      if (!d.box || valueOf(d) == null) continue;
      const f = first.get(bucketOf(d));
      if (!f || d.at < f.at) first.set(bucketOf(d), d);
    }
    return [...first]
      .map(([k, d]) => ({ k, t: timeOf(d), day: dayOf(d) }))
      .sort((a, b) => a.t - b.t);
  });
  let slotOf = $derived(new Map(slots.map((s, i) => [s.k, i])));

  // A point's t is its place along the bottom (see slots), not a time.
  let boxes = $derived.by((): BoxLine[] => {
    const played = tallies.filter((d) => d.box);
    const byBox = group(played, (d) => boxKey(d.box!));
    return [...byBox]
      .map(([key, list]) => {
        const points: BoxPoint[] = [];
        for (const bucket of group(list, (d) => d.session ?? d.day).values()) {
          const vs = bucket.flatMap((d) => valueOf(d) ?? []);
          if (!vs.length) continue;
          const first = bucket.reduce((a, b) => (b.at < a.at ? b : a));
          points.push({
            t: slotOf.get(bucketOf(first))!,
            v: vs.reduce((s, v) => s + v, 0) / vs.length,
            lo: Math.min(...vs),
            hi: Math.max(...vs),
            n: bucket.reduce((s, d) => s + d.n, 0),
            when: when(first),
          });
        }
        const squares = [...group(list, (d) => `${d.string}:${d.fret}`).values()]
          .map((l) =>
            l
              .flatMap((d) => {
                const v = valueOf(d);
                return v == null ? [] : [{ t: slotOf.get(bucketOf(d))!, v, d }];
              })
              .sort((a, b) => a.t - b.t),
          )
          .filter((l) => l.length);
        return { key, box: list[0].box!, points: points.sort((a, b) => a.t - b.t), squares };
      })
      .filter((b) => b.points.length);
  });

  let allPoints = $derived(boxes.flatMap((b) => b.points));
  let top = $derived(colorBy === 'speed' ? niceCeil(Math.max(1, ...allPoints.map((p) => p.hi))) : 1);
  let ticks = $derived([0, 0.25, 0.5, 0.75, 1].map((f) => f * top));

  /**
   * The top of the scale: four of the smallest round step (1, 1.5, 2, 2.5, 3, 4,
   * 5, 6, 8 times a power of ten, kept whole) that reaches `v`. 101 → 120.
   */
  function niceCeil(v: number): number {
    const quarter = v / 4;
    const p = 10 ** Math.floor(Math.log10(quarter));
    for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) {
      const step = m * p;
      if (step >= quarter && Number.isInteger(step)) return 4 * step;
    }
    return 40 * p;
  }

  /** The left edge of place i (a fraction allowed); a point sits in the middle of its place. */
  const edge = (i: number) => M.left + (i / Math.max(1, slots.length)) * (W - M.left - M.right);
  const x = (i: number) => edge(i + 0.5);
  const y = (v: number) => M.top + (1 - v / top) * (H - M.top - M.bottom);
  const path = (ps: { t: number; v: number }[]) => ps.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  /** The shading: along the fastest squares, then back along the slowest. */
  const band = (ps: BoxPoint[]) =>
    `${ps.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.hi).toFixed(1)}`).join(' ')} ${[...ps]
      .reverse()
      .map((p) => `L${x(p.t).toFixed(1)},${y(p.lo).toFixed(1)}`)
      .join(' ')} Z`;
  const fmt = (v: number) => (colorBy === 'speed' ? `${Math.round(v)}` : `${Math.round(v * 100)}%`);

  /**
   * The dates along the bottom, at the first place of each day played, and a
   * line between days (stronger where days were skipped). With more than eight
   * days, weeks (from Monday) instead; with more than eight weeks, months.
   */
  let axis = $derived.by(() => {
    const week = (day: number) => Math.floor((day + 3) / 7); // 1970-01-01 was a Thursday
    const month = (day: number) => {
      const d = new Date(day * DAY);
      return d.getUTCFullYear() * 12 + d.getUTCMonth();
    };
    const count = (f: (day: number) => number) => new Set(slots.map((s) => f(s.day))).size;
    const period = count((d) => d) <= 8 ? (d: number) => d : count(week) <= 8 ? week : month;
    const labels: { x: number; label: string }[] = [];
    const lines: { x: number; gap: boolean }[] = [];
    let prev: number | null = null;
    slots.forEach((s, i) => {
      const p = period(s.day);
      if (p === prev) return;
      if (prev != null) lines.push({ x: edge(i), gap: p - prev > 1 });
      prev = p;
      // Labels closer than this would run into each other.
      if (labels.length && x(i) - labels[labels.length - 1].x < 44) return;
      const d = new Date(s.day * DAY);
      labels.push({ x: x(i), label: `${d.getUTCMonth() + 1}/${d.getUTCDate()}` });
    });
    return { labels, lines };
  });

  /**
   * The box line under the pointer and its point, or the point of a selected box's square.
   * Raw, so they stay the very objects in `boxes` (a proxy would never be === to them).
   */
  let hoverBox = $state.raw<BoxLine | null>(null);
  let hoverPoint = $state.raw<BoxPoint | null>(null);
  let hoverSquare = $state.raw<SquarePoint | null>(null);
  let selBox = $derived(boxes.find((b) => b.key === selected) ?? null);
  /** The line drawn as hovered: the one under the pointer here, else the one under it on the board. */
  let litBox = $derived(hoverBox ?? boxes.find((b) => b.key === hovered) ?? null);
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
    let best: { box: BoxLine | null; point: BoxPoint | null; square: SquarePoint | null } | null = null;
    let bestD = 24;
    for (const box of boxes)
      for (const p of box.points) {
        const d = dist(p);
        if (d < bestD) [best, bestD] = [{ box, point: p, square: null }, d];
      }
    // The selected box's squares, when the pointer is clearly nearer one of them than
    // any box's point (a square's point often sits right on its box's).
    const lead = best ? 4 : 0;
    if (selBox)
      for (const line of selBox.squares)
        for (const p of line) {
          const d = dist(p) + lead;
          if (d < bestD) [best, bestD] = [{ box: null, point: null, square: p }, d];
        }
    const box = best?.box ?? null;
    const square = best?.square ?? null;
    if (box !== hoverBox) onHover(box?.box ?? null);
    if (square?.d !== hoverSquare?.d) onHoverSquare(square ? { string: square.d.string, fret: square.d.fret } : null);
    hoverBox = box;
    hoverPoint = best?.point ?? null;
    hoverSquare = square;
  }

  /** Select the line clicked; clicking it again, or away from every line, lets it go. */
  function onClick(e: MouseEvent) {
    onMove(e); // what is under the pointer now
    if (hoverSquare) return;
    onSelect(hoverBox && hoverBox !== selBox ? hoverBox.box : null);
  }

  function leave() {
    if (hoverBox) onHover(null);
    if (hoverSquare) onHoverSquare(null);
    hoverBox = null;
    hoverPoint = null;
    hoverSquare = null;
  }

  const boxName = (b: FretBox) => {
    const frets = b.loFret === b.hiFret ? ai(`fret ${b.loFret}`) : ai(`frets ${b.loFret}–${b.hiFret}`);
    return b.loString === b.hiString
      ? ai(`String ${b.loString} · ${frets}`)
      : ai(`Strings ${b.loString}–${b.hiString} · ${frets}`);
  };
  const squareName = (d: FretTally) => {
    const midi = pitchAt(d.string, d.fret, tuning);
    return `${labelNames(mod12(midi), 'all').join('/')} (${Math.floor(midi / 12) - 1})`;
  };
  const tipAt = (t: number, v: number) => ({ left: `${(x(t) / W) * 100}%`, top: `${(y(v) / H) * 100}%`, flip: x(t) > W * 0.7 });
</script>

{#if allPoints.length}
  <div class="chart">
    <!-- Clicking a line is a pointer shortcut; the board picks boxes the same way. -->
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={colorBy === 'speed'
        ? sessions
          ? ai('Notes per minute per box, per session')
          : ai('Notes per minute per box, per day')
        : sessions
          ? ai('Accuracy per box, per session')
          : ai('Accuracy per box, per day')}
      onpointermove={onMove}
      onpointerleave={leave}
      onclick={onClick}
      class:pointing={hoverBox}
    >
      {#each ticks as t}
        <line class="grid" x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} />
        <text class="axis" x={M.left - 8} y={y(t) + 4} text-anchor="end">{fmt(t)}</text>
      {/each}
      {#each axis.lines as l}
        <line class="day-line" class:gap={l.gap} x1={l.x} x2={l.x} y1={M.top} y2={H - M.bottom} />
      {/each}
      {#each axis.labels as l}
        <text class="axis" x={l.x} y={H - 8} text-anchor="middle">{l.label}</text>
      {/each}
      {#each boxes as b (b.key)}
        {#if b !== selBox}
          <g class="box" class:lit={b === litBox} class:dim={(selBox || litBox) && b !== litBox}>
            {#if b.points.length > 1}
              <path class="band" d={band(b.points)} />
              <path class="mean" d={path(b.points)} />
            {:else}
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
        <circle class="mean-dot" cx={x(tipPoint.t)} cy={y(tipPoint.v)} r="4" />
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
            <circle class="mean-dot" cx={x(p.t)} cy={y(p.v)} r={p === tipPoint ? 4 : 2.5} />
          {/each}
        </g>
        {#if litSquareLine}
          {#if litSquareLine.length > 1}<path class="square on" d={path(litSquareLine)} />{/if}
          {#each litSquareLine as p}
            <circle class="square-dot on" cx={x(p.t)} cy={y(p.v)} r={p === squareTip ? 3 : 1.8} />
          {/each}
        {/if}
      {/if}
    </svg>
    {#if litBox && tipPoint}
      {@const at = tipAt(tipPoint.t, tipPoint.v)}
      <div class="tip" class:flip={at.flip} style:left={at.left} style:top={at.top}>
        <strong>{boxName(litBox.box)}</strong>
        <span class="num"
          >{colorBy === 'speed' ? ai(`${fmt(tipPoint.v)} notes/min`) : ai(`${fmt(tipPoint.v)} accuracy`)}
          <span class="muted">({fmt(tipPoint.lo)}–{fmt(tipPoint.hi)})</span></span
        >
        <span class="num">{tipPoint.n} {tipPoint.n === 1 ? ai('try') : ai('tries')}</span>
        <span class="muted num">{tipPoint.when}</span>
      </div>
    {:else if squareTip}
      {@const at = tipAt(squareTip.t, squareTip.v)}
      <div class="tip" class:flip={at.flip} style:left={at.left} style:top={at.top}>
        <strong>{squareName(squareTip.d)}</strong>
        <span class="muted">{ai(`String ${squareTip.d.string} · fret ${squareTip.d.fret}`)}</span>
        <span class="num"
          >{colorBy === 'speed' ? ai(`${fmt(squareTip.v)} notes/min`) : ai(`${fmt(squareTip.v)} accuracy`)} · {squareTip.d.n}
          {squareTip.d.n === 1 ? ai('try') : ai('tries')}</span
        >
        <span class="muted num">{when(squareTip.d)}</span>
      </div>
    {/if}
  </div>
{/if}

<style>
  .chart {
    position: relative;
  }
  svg {
    width: 100%;
    height: auto;
    display: block;
    touch-action: none;
  }
  .grid {
    stroke: var(--grid);
    stroke-width: 1;
  }
  .day-line {
    stroke: var(--sub-color);
    stroke-width: 1;
    opacity: 0.3;
  }
  .day-line.gap {
    stroke-dasharray: 3 3;
    opacity: 0.7;
  }
  .axis {
    fill: var(--ink-2);
    font-size: 11px;
  }
  .box {
    transition: opacity 0.125s;
  }
  .box.dim {
    opacity: 0.3;
  }
  .box.lit .mean {
    stroke-width: 2.5;
  }
  .box.lit .mean-dot {
    r: 3;
  }
  .pointing {
    cursor: pointer;
  }
  /* From the box's slowest square to its fastest. */
  .band {
    fill: var(--accent);
    fill-opacity: 0.14;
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
    stroke: var(--accent);
    stroke-width: 1.5;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
  }
  .mean.on {
    stroke-width: 2.5;
  }
  .mean-dot {
    fill: var(--accent);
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
    transform: translate(12px, -50%);
    background: var(--surface-3);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 0.4rem 0.6rem;
    display: flex;
    flex-direction: column;
    font-size: 0.8rem;
    pointer-events: none;
    white-space: nowrap;
  }
  .tip.flip {
    transform: translate(calc(-100% - 12px), -50%);
  }
</style>
