<script lang="ts">
  // The neck as a grid of squares (strings x frets), colored by each square's
  // rolling stats, with the practice box on top. Drag inside the box to move it,
  // drag an edge or corner to resize it; it never grows to hold a pitch twice.
  // Keyboard: arrows move the box, Shift+arrows resize it.
  import {
    FRET_COUNT,
    STANDARD_TUNING,
    boxPitchClasses,
    cellKey,
    inBox,
    pitchAt,
    shiftBox,
    spellings,
    stepToward,
    type CellStats,
    type FretBox,
    type Spelling,
  } from '../../../shared/fretboard';
  import { SHARP_NAMES, midiName, mod12 } from '../../../shared/theory';
  import type { ColorBy } from '../../../shared/types';

  let {
    box,
    onBoxChange,
    locked = false,
    cells,
    colorBy,
    showNames,
    spelling,
    flash = null,
  }: {
    box: FretBox;
    onBoxChange: (box: FretBox) => void;
    /** A round is running: the box stays put, names and tooltips are hidden. */
    locked?: boolean;
    cells: Record<string, CellStats>;
    colorBy: ColorBy;
    showNames: boolean;
    spelling: Spelling;
    flash?: { key: string; seq: number } | null;
  } = $props();

  const tuning = STANDARD_TUNING;
  const N = tuning.length;
  const strings = Array.from({ length: N }, (_, i) => i + 1);
  const frets = Array.from({ length: FRET_COUNT + 1 }, (_, f) => f);
  const MARKERS = new Set([3, 5, 7, 9, 12, 15, 17, 19, 21, 24]);
  const DOUBLE = new Set([12, 24]);

  // Geometry, in viewBox units.
  const LABEL_W = 24;
  const OPEN_W = 42;
  const FRET_W = 44;
  const ROW_H = 40;
  const TOP = 6;
  const NUMS_H = 22;
  const RIGHT = 4;
  const NUT_X = LABEL_W + OPEN_W;
  const NECK_H = N * ROW_H;
  const W = NUT_X + FRET_COUNT * FRET_W + RIGHT;
  const H = TOP + NECK_H + NUMS_H;
  const fx = (f: number) => (f === 0 ? LABEL_W : NUT_X + (f - 1) * FRET_W);
  const fw = (f: number) => (f === 0 ? OPEN_W : FRET_W);
  const sy = (s: number) => TOP + (s - 1) * ROW_H;

  // Sequential blue ramp (steps 650 -> 100 of the app palette). On the dark
  // surface the dark end recedes, so brighter means slower / more errors: the
  // squares that need work stand out.
  const STEPS = ['#0f4a96', '#1b64be', '#257de0', '#519ced', '#84b9f3', '#b6d5f8', '#cce3fd'];
  /** Steps from here on are light enough for dark text (APCA). */
  const DARK_TEXT_FROM = 4;
  const SPEED_EDGES = [700, 900, 1200, 1600, 2200, 3000]; // ms, upper bounds
  const ERROR_EDGES = [0, 0.05, 0.1, 0.2, 0.3, 0.5];
  const LEGEND: Record<ColorBy, { labels: string[]; title: string }> = {
    speed: {
      labels: ['< 0.7', '0.7–0.9', '0.9–1.2', '1.2–1.6', '1.6–2.2', '2.2–3', '3 s +'],
      title: 'Average time, seconds (last 30 tries per square)',
    },
    accuracy: {
      labels: ['0%', '≤ 5%', '≤ 10%', '≤ 20%', '≤ 30%', '≤ 50%', '> 50%'],
      title: 'Tries with a wrong note first (last 30 per square)',
    },
  };

  function bin(v: number, edges: number[]): number {
    const i = edges.findIndex((e) => v <= e);
    return i < 0 ? edges.length : i;
  }

  function step(st: CellStats | undefined): number | null {
    if (!st || st.n === 0) return null;
    if (colorBy === 'accuracy') return bin(st.errorRate, ERROR_EDGES);
    return st.meanMs == null ? null : bin(st.meanMs, SPEED_EDGES);
  }

  /** Seconds in at most four characters: 0.84, 12.3, 145. */
  const secs = (ms: number | null) =>
    ms == null ? '–' : (ms / 1000).toFixed(ms < 9995 ? 2 : ms < 99950 ? 1 : 0);
  const pct = (r: number) => `${Math.round(r * 100)}%`;
  const noteName = (s: number, f: number) => spellings(mod12(pitchAt(s, f, tuning)), spelling).join('/');
  const stringName = (s: number) => SHARP_NAMES[mod12(pitchAt(s, 0, tuning))];

  let names = $derived(showNames && !locked);

  // Box rectangle.
  let bx = $derived(fx(box.loFret));
  let bw = $derived(fx(box.hiFret) + fw(box.hiFret) - bx);
  let by = $derived(sy(box.loString));
  let bh = $derived((box.hiString - box.loString + 1) * ROW_H);
  let noteCount = $derived(boxPitchClasses(box, tuning).length);

  type Handle = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
  let svgEl: SVGSVGElement;
  let wrapEl: HTMLDivElement;
  let drag = $state<{ kind: Handle; start: FretBox; from: { s: number; f: number } } | null>(null);
  let hover = $state<{ s: number; f: number; x: number; y: number } | null>(null);

  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const same = (a: FretBox, b: FretBox) =>
    a.loString === b.loString && a.hiString === b.hiString && a.loFret === b.loFret && a.hiFret === b.hiFret;

  /** The square under the pointer (clamped onto the neck), and whether it is really over one. */
  function cellAt(e: PointerEvent) {
    const r = svgEl.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const y = ((e.clientY - r.top) / r.height) * H;
    const s = clamp(Math.floor((y - TOP) / ROW_H) + 1, 1, N);
    const f = x < NUT_X ? 0 : clamp(Math.floor((x - NUT_X) / FRET_W) + 1, 1, FRET_COUNT);
    const over = x >= LABEL_W && x < W - RIGHT && y >= TOP && y < TOP + NECK_H;
    return { s, f, over };
  }

  function grab(e: PointerEvent, kind: Handle) {
    if (locked || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    svgEl.setPointerCapture(e.pointerId);
    const c = cellAt(e);
    drag = { kind, start: { ...box }, from: { s: c.s, f: c.f } };
    hover = null;
  }

  function onMove(e: PointerEvent) {
    const c = cellAt(e);
    if (drag) {
      const b = drag.start;
      let next: FretBox;
      if (drag.kind === 'move') {
        next = shiftBox(b, c.s - drag.from.s, c.f - drag.from.f, tuning);
      } else {
        const t = { ...b };
        if (drag.kind.includes('w')) t.loFret = Math.min(c.f, b.hiFret);
        if (drag.kind.includes('e')) t.hiFret = Math.max(c.f, b.loFret);
        if (drag.kind.includes('n')) t.loString = Math.min(c.s, b.hiString);
        if (drag.kind.includes('s')) t.hiString = Math.max(c.s, b.loString);
        next = stepToward(b, t, tuning);
      }
      if (!same(next, box)) onBoxChange(next);
      return;
    }
    if (locked || !c.over) {
      hover = null;
      return;
    }
    const r = wrapEl.getBoundingClientRect();
    hover = { s: c.s, f: c.f, x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function release() {
    drag = null;
  }

  const ARROWS: Record<string, [number, number]> = {
    ArrowLeft: [0, -1],
    ArrowRight: [0, 1],
    ArrowUp: [-1, 0],
    ArrowDown: [1, 0],
  };

  function onKey(e: KeyboardEvent) {
    const d = ARROWS[e.key];
    if (locked || !d) return;
    e.preventDefault();
    const [ds, df] = d;
    const next = e.shiftKey
      ? stepToward(box, { ...box, hiString: box.hiString + ds, hiFret: box.hiFret + df }, tuning)
      : shiftBox(box, ds, df, tuning);
    if (!same(next, box)) onBoxChange(next);
  }

  let tip = $derived.by(() => {
    if (!hover || drag || locked) return null;
    const st = cells[cellKey(hover.s, hover.f)];
    const midi = pitchAt(hover.s, hover.f, tuning);
    return {
      title: `${noteName(hover.s, hover.f)} (${midiName(midi)}) · string ${hover.s}, ${hover.f === 0 ? 'open' : `fret ${hover.f}`}`,
      body: st?.n
        ? `${secs(st.meanMs)} s average · ${pct(st.errorRate)} with a wrong note first · ${st.n} ${st.n === 1 ? 'try' : 'tries'}`
        : 'No tries yet',
      x: hover.x,
      y: hover.y,
      flip: hover.x > wrapEl.clientWidth - 280,
    };
  });
</script>

<div class="board" bind:this={wrapEl}>
  <svg
    bind:this={svgEl}
    viewBox={`0 0 ${W} ${H}`}
    class:dragging={drag}
    onpointermove={onMove}
    onpointerup={release}
    onpointercancel={release}
    onpointerleave={() => (hover = null)}
    role="group"
    aria-label={`Fretboard, open string to fret ${FRET_COUNT}, colored by ${colorBy === 'speed' ? 'average time' : 'error rate'}`}
  >
    <!-- Neck (the open-string column stays on the plain surface, left of the nut). -->
    <g aria-hidden="true">
      <rect x={NUT_X} y={TOP} width={FRET_COUNT * FRET_W} height={NECK_H} class="neck" />
      {#each [...MARKERS] as m}
        {#if DOUBLE.has(m)}
          <circle cx={fx(m) + FRET_W / 2} cy={sy(2) + ROW_H} r="5" class="inlay" />
          <circle cx={fx(m) + FRET_W / 2} cy={sy(5)} r="5" class="inlay" />
        {:else}
          <circle cx={fx(m) + FRET_W / 2} cy={sy(4)} r="5" class="inlay" />
        {/if}
      {/each}
      {#each frets.slice(1) as f}
        <line x1={fx(f) + FRET_W} x2={fx(f) + FRET_W} y1={TOP} y2={TOP + NECK_H} class="wire" />
      {/each}
      {#each strings as s}
        <line
          x1={LABEL_W}
          x2={W - RIGHT}
          y1={sy(s) + ROW_H / 2}
          y2={sy(s) + ROW_H / 2}
          class="string"
          stroke-width={0.9 + (s - 1) * 0.3}
        />
        <text x={LABEL_W / 2} y={sy(s) + ROW_H / 2 + 4} class="sname">{stringName(s)}</text>
      {/each}
      <rect x={NUT_X - 2.5} y={TOP} width="5" height={NECK_H} class="nut" />

      <!-- Squares. -->
      {#each strings as s}
        {#each frets as f}
          {@const st = cells[cellKey(s, f)]}
          {@const k = step(st)}
          {@const dark = k != null && k >= DARK_TEXT_FROM}
          {@const cx = fx(f) + fw(f) / 2}
          <g class="cell" class:out={!inBox(box, s, f)} data-cell={cellKey(s, f)}>
            {#if k != null}
              <rect x={fx(f) + 2} y={sy(s) + 2} width={fw(f) - 4} height={ROW_H - 4} rx="4" fill={STEPS[k]} />
            {/if}
            {#if names}
              <text x={cx} y={st?.n ? sy(s) + 11 : sy(s) + ROW_H / 2 + 4} class="name" class:on-fill={k != null} class:dark
                >{noteName(s, f)}</text
              >
            {/if}
            {#if st?.n}
              <text x={cx} y={sy(s) + (names ? 25 : 19)} class="time" class:on-fill={k != null} class:dark>{secs(st.meanMs)}</text>
              <text x={cx} y={sy(s) + (names ? 35 : 32)} class="err" class:on-fill={k != null} class:dark>{pct(st.errorRate)}</text>
            {/if}
          </g>
        {/each}
      {/each}

      {#if flash}
        {@const [fs, ff] = flash.key.split(':').map(Number)}
        {#key flash.seq}
          <rect x={fx(ff) + 1} y={sy(fs) + 1} width={fw(ff) - 2} height={ROW_H - 2} rx="5" class="flash" />
        {/key}
      {/if}

      <!-- Fret numbers. -->
      {#each frets as f}
        <text x={fx(f) + fw(f) / 2} y={TOP + NECK_H + 16} class="fnum" class:marker={MARKERS.has(f)}>{f}</text>
      {/each}
    </g>

    <!-- The practice box. -->
    <g
      class="box"
      class:locked
      role="button"
      tabindex={locked ? -1 : 0}
      aria-roledescription="practice box"
      aria-label={`Practice box: ${box.loFret === box.hiFret ? `fret ${box.loFret}` : `frets ${box.loFret} to ${box.hiFret}`}, strings ${box.loString} to ${box.hiString}, ${noteCount} notes.${locked ? '' : ' Arrow keys move it; Shift and arrow keys resize it.'}`}
      onkeydown={onKey}
      onpointerdown={(e) => {
        const h = (e.target as Element).getAttribute('data-h') as Handle | null;
        if (h) grab(e, h);
      }}
    >
      <rect x={bx} y={by} width={bw} height={bh} rx="6" class="box-area" data-h="move" />
      <rect x={bx} y={by} width={bw} height={bh} rx="6" class="box-line" />
      {#if !locked}
        <rect x={bx - 7} y={by + 10} width="14" height={bh - 20} class="hit ew" data-h="w" />
        <rect x={bx + bw - 7} y={by + 10} width="14" height={bh - 20} class="hit ew" data-h="e" />
        <rect x={bx + 10} y={by - 7} width={bw - 20} height="14" class="hit ns" data-h="n" />
        <rect x={bx + 10} y={by + bh - 7} width={bw - 20} height="14" class="hit ns" data-h="s" />
        <rect x={bx - 8} y={by - 8} width="18" height="18" class="hit nwse" data-h="nw" />
        <rect x={bx + bw - 10} y={by - 8} width="18" height="18" class="hit nesw" data-h="ne" />
        <rect x={bx - 8} y={by + bh - 10} width="18" height="18" class="hit nesw" data-h="sw" />
        <rect x={bx + bw - 10} y={by + bh - 10} width="18" height="18" class="hit nwse" data-h="se" />
        <!-- Grips: where the handles are. -->
        <rect x={bx - 3} y={by + bh / 2 - 10} width="6" height="20" rx="3" class="grip" />
        <rect x={bx + bw - 3} y={by + bh / 2 - 10} width="6" height="20" rx="3" class="grip" />
        <rect x={bx + bw / 2 - 10} y={by - 3} width="20" height="6" rx="3" class="grip" />
        <rect x={bx + bw / 2 - 10} y={by + bh - 3} width="20" height="6" rx="3" class="grip" />
      {/if}
    </g>
  </svg>

  {#if tip}
    <div class="tip" style:left={`${tip.x}px`} style:top={`${tip.y}px`} class:flip={tip.flip} role="tooltip">
      <strong>{tip.title}</strong>
      <span>{tip.body}</span>
    </div>
  {/if}
</div>

<div class="legend" aria-label={LEGEND[colorBy].title}>
  <span class="legend-title">{LEGEND[colorBy].title}</span>
  <span class="ramp">
    {#each STEPS as c, i}
      <span class="swatch-cell">
        <span class="swatch" style:background={c}></span>
        <span class="lab">{LEGEND[colorBy].labels[i]}</span>
      </span>
    {/each}
  </span>
  <span class="swatch-cell none">
    <span class="swatch empty"></span>
    <span class="lab">No tries yet</span>
  </span>
</div>

<style>
  .board {
    position: relative;
  }
  svg {
    display: block;
    width: 100%;
    height: auto;
    user-select: none;
    touch-action: none;
  }
  svg.dragging {
    cursor: grabbing;
  }
  .neck {
    fill: var(--surface-2);
  }
  .inlay {
    fill: #2e2e2e;
  }
  .wire {
    stroke: #3a3a3a;
    stroke-width: 1.5;
  }
  .string {
    stroke: #5c5c5c;
  }
  .nut {
    fill: #8c8c8c;
  }
  .sname {
    fill: var(--ink-2);
    font-size: 12px;
    font-weight: 600;
    text-anchor: middle;
  }
  .cell.out {
    opacity: 0.38;
  }
  .cell text {
    text-anchor: middle;
    font-variant-numeric: tabular-nums;
    pointer-events: none;
  }
  .name {
    font-size: 10px;
    font-weight: 600;
    fill: var(--ink-2);
  }
  .time {
    font-size: 13px;
    font-weight: 700;
    fill: var(--ink);
  }
  .err {
    font-size: 10px;
    fill: var(--ink-2);
  }
  .on-fill {
    fill: #ffffff;
  }
  .on-fill.dark {
    fill: #0b0b0b;
  }
  .flash {
    fill: none;
    stroke: #ffffff;
    stroke-width: 3;
    pointer-events: none;
    animation: flash 0.9s ease-out forwards;
  }
  @keyframes flash {
    from {
      stroke-opacity: 1;
    }
    to {
      stroke-opacity: 0;
    }
  }
  .fnum {
    fill: var(--ink-3);
    font-size: 11px;
    text-anchor: middle;
  }
  .fnum.marker {
    fill: var(--ink-2);
    font-weight: 700;
  }
  .box {
    outline: none;
  }
  .box-area {
    fill: transparent;
    cursor: grab;
  }
  .dragging .box-area {
    cursor: grabbing;
  }
  .box.locked .box-area {
    cursor: default;
  }
  .box-line {
    fill: none;
    stroke: var(--accent);
    stroke-width: 3;
    pointer-events: none;
  }
  .box:focus-visible .box-line {
    stroke: var(--accent-ink);
    stroke-width: 4;
  }
  .hit {
    fill: transparent;
  }
  .hit.ew {
    cursor: ew-resize;
  }
  .hit.ns {
    cursor: ns-resize;
  }
  .hit.nwse {
    cursor: nwse-resize;
  }
  .hit.nesw {
    cursor: nesw-resize;
  }
  .grip {
    fill: var(--accent-ink);
    pointer-events: none;
  }
  .tip {
    position: absolute;
    transform: translate(12px, 14px);
    background: var(--surface-3);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 0.45rem 0.65rem;
    font-size: 0.82rem;
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
    pointer-events: none;
    white-space: nowrap;
    z-index: 2;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
  }
  .tip.flip {
    transform: translate(calc(-100% - 12px), 14px);
  }
  .tip span {
    color: var(--ink-2);
  }
  .legend {
    display: flex;
    align-items: center;
    gap: 1rem;
    flex-wrap: wrap;
    margin-top: 0.6rem;
    font-size: 0.78rem;
    color: var(--ink-2);
  }
  .ramp {
    display: flex;
    gap: 2px;
  }
  .swatch-cell {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.15rem;
  }
  .swatch {
    width: 3.2rem;
    height: 0.7rem;
    border-radius: 3px;
  }
  .ramp .swatch-cell:first-child .swatch {
    border-radius: 4px 3px 3px 4px;
  }
  .swatch.empty {
    width: 1.6rem;
    background: var(--surface-2);
    border: 1px dashed var(--axis);
  }
  .lab {
    font-variant-numeric: tabular-nums;
  }
</style>
