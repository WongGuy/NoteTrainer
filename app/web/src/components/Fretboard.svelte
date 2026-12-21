<script lang="ts">
  // The neck as a grid of squares (strings x frets), colored by each square's
  // rolling stats, with the practice box on top (no box: the stats alone). Drag inside the box to move it,
  // drag an edge or corner to resize it (when `resizable`); it never grows to hold a pitch twice.
  // When a pitch stops it, the two squares that would sound that pitch light up.
  // Keyboard: arrows move the box, Shift+arrows resize it (when `resizable`).
  // With `split` on, each black-key square is cut along a slanted line: the
  // sharp's stats on the left, the flat's on the right.
  import type { Snippet } from 'svelte';
  import { NO_TRIES } from '../lib/labels';
  import { ai } from '../../../shared/ai';
  import {
    STANDARD_TUNING,
    FILL_TRIES,
    cellKey,
    drillPitchClasses,
    enharmonicNames,
    inBox,
    labelNames,
    pitchAt,
    pitchBlocks,
    shiftBox,
    spelledKey,
    spellings,
    stepToward,
    type CellStats,
    type FretBox,
    type PitchBlock,
    type Spelling,
  } from '../../../shared/fretboard';
  import { FLAT_NAMES, SHARP_NAMES, mod12 } from '../../../shared/theory';
  import { stringNames } from '../../../shared/instruments';
  import type { ColorBy } from '../../../shared/types';
  import { activeTheme, heatCss, heatFill } from '../lib/themes';
  import { synced } from '../lib/settings.svelte';

  let {
    tuning = STANDARD_TUNING,
    box = null,
    onBoxChange = () => {},
    resizable = true,
    locked = false,
    cells,
    spelled = {},
    split = false,
    colorBy,
    showNames,
    spelling,
    flash = null,
    frets,
    still = null,
    pick = null,
    mark = null,
    boxTip = null,
    boxHovered = false,
  }: {
    /** Open strings, lowest first: the instrument drawn. */
    tuning?: readonly number[];
    box?: FretBox | null;
    onBoxChange?: (box: FretBox) => void;
    /** Edges and corners can be dragged (a custom box); otherwise the box only moves. */
    resizable?: boolean;
    /** A round is running: the box stays put, names and tooltips are hidden. */
    locked?: boolean;
    cells: Record<string, CellStats>;
    /** Stats per square and name asked, keyed by spelledKey: the halves of a split square. */
    spelled?: Record<string, CellStats>;
    /** Split black-key squares into a sharp half (left) and a flat half (right). */
    split?: boolean;
    colorBy: ColorBy;
    showNames: boolean;
    spelling: Spelling;
    flash?: { key: string; seq: number } | null;
    /** Highest fret drawn; the box stays at or below it. */
    frets: number;
    /**
     * A picture, not a control (the theme preview): fills its width, no legend,
     * the flash held, and `block` drawn as if a step toward it had been refused.
     */
    still?: { block?: { want: FretBox; move: boolean } } | null;
    /**
     * The Stats page: the square under the pointer and clicks are reported (a
     * click off every square as null), and the box is only drawn: it can't be
     * focused. A `kept` (selected) box is drawn solid and can be dragged (moved,
     * not resized); otherwise it is a faint preview of what a click would select.
     */
    pick?: {
      onHover: (c: { string: number; fret: number } | null) => void;
      onClick: (c: { string: number; fret: number } | null) => void;
      kept?: boolean;
    } | null;
    /** A square outlined, its tooltip showing (Stats: the square whose line is hovered in the chart). */
    mark?: { string: number; fret: number } | null;
    /** Stats: shown in place of the note's tooltip while picking a box (none kept) or dragging the kept one. */
    boxTip?: Snippet | null;
    /** Stats: the box is hovered in the chart, so boxTip shows over it. */
    boxHovered?: boolean;
  } = $props();

  let N = $derived(tuning.length);
  let strings = $derived(Array.from({ length: N }, (_, i) => i + 1));
  let fretList = $derived(Array.from({ length: frets + 1 }, (_, f) => f));
  const MARKERS = new Set([3, 5, 7, 9, 12, 15, 17, 19, 21, 24]);
  let markers = $derived([...MARKERS].filter((m) => m <= frets));
  const DOUBLE = new Set([12, 24]);

  // Geometry, in viewBox units.
  const LABEL_W = 24;
  const OPEN_W = 42;
  const FRET_W = 44;
  const ROW_H = 40;
  /** Row of position dots above the neck. */
  const DOTS_H = 14;
  const TOP = DOTS_H + 4;
  const NUMS_H = 22;
  const RIGHT = 4;
  const NUT_X = LABEL_W + OPEN_W;
  let NECK_H = $derived(N * ROW_H);
  let W = $derived(NUT_X + frets * FRET_W + RIGHT);
  /** Width of a 20-fret board: its height is the tallest the board gets, so fewer frets only make it narrower. */
  const MAX_H_W = NUT_X + 20 * FRET_W + RIGHT;
  let H = $derived(TOP + NECK_H + NUMS_H);
  /** Double inlays sit a third of the way in from each edge (between strings), singles in the middle. */
  let inlayRows = $derived(Math.max(1, Math.floor(N / 3)));
  const fx = (f: number) => (f === 0 ? LABEL_W : NUT_X + (f - 1) * FRET_W);
  const fw = (f: number) => (f === 0 ? OPEN_W : FRET_W);
  const sy = (s: number) => TOP + (s - 1) * ROW_H;

  // The theme's heat gradient (lib/themes.ts): each square at its own point on it.
  let theme = $derived(activeTheme(synced.settings));
  /** Fill at `p` (0 worst, 1 best), and whether text on it goes in the background color. */
  const fillAt = (p: number) => heatFill(theme, p);
  /**
   * A square with fewer than FILL_TRIES tries is filled faintly: its color
   * is only a first guess. Faint fills stay dark enough for white text.
   */
  const FAINT_OPACITY = 0.35;
  /**
   * The legend's ticks, worst to best, evenly spaced along the gradient. A
   * square sits between the two ticks its value falls between; past the ends
   * it takes the end color.
   */
  const LEGEND: Record<ColorBy, { ticks: number[]; unit: string; title: string }> = {
    speed: { ticks: [20, 30, 40, 50, 60, 80], unit: '', title: 'Notes per minute (last 30 per note)' },
    accuracy: { ticks: [50, 70, 80, 90, 95, 100], unit: '%', title: 'Accuracy (last 30 per note)' },
  };

  function place(v: number, ticks: number[]): number {
    const last = ticks.length - 1;
    if (v <= ticks[0]) return 0;
    if (v >= ticks[last]) return 1;
    const i = ticks.findIndex((t) => v < t) - 1;
    return (i + (v - ticks[i]) / (ticks[i + 1] - ticks[i])) / last;
  }

  /** The square's point on the gradient, 0 (worst) to 1 (best); null with no tries. */
  function heatPos(st: CellStats | undefined): number | null {
    if (!st || st.n === 0) return null;
    if (colorBy === 'accuracy') return place(100 * (1 - st.errorRate), LEGEND.accuracy.ticks);
    return st.meanMs == null ? null : place(60000 / st.meanMs, LEGEND.speed.ticks);
  }

  /** Notes per minute from the average time per note, as a whole number. */
  const npm = (ms: number | null) => (ms == null || ms <= 0 ? '–' : `${Math.round(60000 / ms)}`);
  /** Accuracy (100% best) from the error rate. */
  const acc = (errorRate: number) => `${Math.round((1 - errorRate) * 100)}%`;
  const noteName = (s: number, f: number) => labelNames(mod12(pitchAt(s, f, tuning)), spelling).join('/');
  /** Name printed on a square: only names the drill asks (naturals-only leaves the black keys blank). */
  const squareName = (s: number, f: number) => spellings(mod12(pitchAt(s, f, tuning)), spelling).join('/');
  let openNames = $derived(stringNames(tuning));
  const stringName = (s: number) => openNames[s - 1];
  /** Note and octave, in the chosen spelling (the first one when both are shown): A3, B♭4. */
  const pitchLabel = (midi: number) => `${labelNames(mod12(midi), spelling)[0]}${Math.floor(midi / 12) - 1}`;

  let names = $derived(showNames && !locked);

  // Split squares. The cut runs like a backslash, leaning SLANT_DEG off vertical
  // through the square's centre: the sharp half is wide at the bottom, the flat
  // half wide at the top, so each half's numbers sit in its wide end.
  const SLANT_DEG = 30;
  /** Gap between a square's fill and its edge, outside the box. */
  const CELL_PAD = 2;
  /** The same inside the box, kept small so the box reads as one block; also each side of a split square's cut. */
  const BOX_PAD = 0.5;
  /** Space left between the two halves' fills, each side of the cut. */
  const HALF_GAP = 1.2;
  const isBlack = (s: number, f: number) => {
    const pc = mod12(pitchAt(s, f, tuning));
    return SHARP_NAMES[pc] !== FLAT_NAMES[pc];
  };
  /**
   * Draw this square split: split view is on, it is a black key, and at least one
   * of its names has tries. With none yet it is drawn whole, like a natural, with
   * its two names centred (A#/Bb).
   */
  const drawSplit = (s: number, f: number) =>
    split &&
    isBlack(s, f) &&
    enharmonicNames(pitchAt(s, f, tuning)).some((n) => (spelled[spelledKey(s, f, n)]?.n ?? 0) > 0);

  /**
   * A split square's two halves: fill outlines and where each line of text goes.
   * `pad` is the fill's inset from the square's edge; text sits as for the usual inset.
   */
  function halves(s: number, f: number, pad = CELL_PAD) {
    const x0 = fx(f) + pad;
    const x1 = fx(f) + fw(f) - pad;
    const y0 = sy(s) + pad;
    const y1 = sy(s) + ROW_H - pad;
    const h = y1 - y0;
    const cx = (x0 + x1) / 2;
    const d = (h / 2) * Math.tan((SLANT_DEG * Math.PI) / 180);
    const xt = cx - d;
    const xb = cx + d;
    /** Where the cut crosses height y (the same line whatever the inset: it turns about the centre). */
    const cut = (y: number) => xt + ((y - y0) / h) * (xb - xt);
    // Measured across the row; in the box, widened so the gap across the slant matches the gap between squares.
    const g = pad === BOX_PAD ? BOX_PAD / Math.cos((SLANT_DEG * Math.PI) / 180) : HALF_GAP;
    const tx0 = fx(f) + CELL_PAD;
    const tx1 = fx(f) + fw(f) - CELL_PAD;
    const ty0 = sy(s) + CELL_PAD;
    /**
     * Centre of a half at text baseline y (font size fs), between the square's side and the cut.
     * Laid out for the usual inset and gap, so text stays put when the box moves over the square.
     */
    const mid = (left: boolean, y: number, fs: number) => {
      const c = cut(y - fs * 0.35);
      const x = left ? (tx0 + c - HALF_GAP) / 2 : (c + HALF_GAP + tx1) / 2;
      return Math.round(x * 100) / 100;
    };
    const pc = mod12(pitchAt(s, f, tuning));
    return {
      box: { x: x0, y: y0, w: x1 - x0, h },
      sides: [
        {
          name: SHARP_NAMES[pc],
          points: `${x0},${y0} ${xt - g},${y0} ${xb - g},${y1} ${x0},${y1}`,
          // Narrow top: name; wide bottom: speed, then accuracy.
          text: { name: { x: mid(true, ty0 + 9, 8.5), y: ty0 + 9 }, time: { x: mid(true, ty0 + 23, 11), y: ty0 + 23 }, err: { x: mid(true, ty0 + 33, 8.5), y: ty0 + 33 } },
        },
        {
          name: FLAT_NAMES[pc],
          points: `${xt + g},${y0} ${x1},${y0} ${x1},${y1} ${xb + g},${y1}`,
          // Wide top: accuracy, then speed; narrow bottom: name.
          text: { err: { x: mid(false, ty0 + 9, 8.5), y: ty0 + 9 }, time: { x: mid(false, ty0 + 21, 11), y: ty0 + 21 }, name: { x: mid(false, ty0 + 33, 8.5), y: ty0 + 33 } },
        },
      ],
    };
  }

  // Box rectangle.
  let bx = $derived(box ? fx(box.loFret) : 0);
  let bw = $derived(box ? fx(box.hiFret) + fw(box.hiFret) - bx : 0);
  let by = $derived(box ? sy(box.loString) : 0);
  let bh = $derived(box ? (box.hiString - box.loString + 1) * ROW_H : 0);
  let noteCount = $derived(box ? drillPitchClasses(box, spelling, tuning).length : 0);

  type Handle = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
  let svgEl: SVGSVGElement;
  let wrapEl: HTMLDivElement;
  let drag = $state<{ kind: Handle; start: FretBox; from: { s: number; f: number } } | null>(null);
  /** The pointer left the square it grabbed the box on: the click that ends the drag is not a click. */
  let dragMoved = false;
  let eatClick = false;
  /** The square under the pointer, and the pointer's x in px from the board's corner. */
  let hover = $state<{ s: number; f: number; x: number } | null>(null);
  /** The pointer's x while dragging, for boxTip. */
  let dragX = $state<number | null>(null);
  const wrapX = (e: MouseEvent) => e.clientX - wrapEl.getBoundingClientRect().left;
  let tipW = $state(0);
  /**
   * Where a tooltip about strings loS..hiS goes, in px from the board's corner:
   * over column x, kept within the board, and off the neck on the side away from
   * those strings: under the fret numbers for the upper strings, on the neck's
   * top edge (over the position dots) for the lower ones.
   */
  function tipPlace(x: number, loS: number, hiS: number) {
    const r = wrapEl.getBoundingClientRect();
    const s = svgEl.getBoundingClientRect();
    const lo = s.left - r.left + tipW / 2;
    const hi = Math.max(lo, s.right - r.left - tipW / 2);
    const below = loS + hiS <= N + 1;
    return {
      left: `${clamp(x, lo, hi)}px`,
      top: `${s.top - r.top + (below ? s.height : (TOP / H) * s.height)}px`,
      below,
    };
  }
  /** The middle of frets loF..hiF, in px from the board's corner. */
  function columnX(loF: number, hiF: number) {
    const r = wrapEl.getBoundingClientRect();
    const s = svgEl.getBoundingClientRect();
    return s.left - r.left + ((fx(loF) + fx(hiF) + fw(hiF)) / 2 / W) * s.width;
  }
  /** What stopped the last drag or key press from going further: repeated pitches. */
  let blocked = $state<{ blocks: PitchBlock[]; move: boolean } | null>(null);
  $effect(() => {
    const b = still?.block;
    if (b && box) showBlocks(box, b.want, b.move);
  });
  let blockedTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(blockedTimer));

  function showBlocks(at: FretBox, want: FretBox, move: boolean) {
    const blocks = pitchBlocks(at, want, move, tuning, frets);
    blocked = blocks.length ? { blocks, move } : null;
  }

  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const same = (a: FretBox, b: FretBox) =>
    a.loString === b.loString && a.hiString === b.hiString && a.loFret === b.loFret && a.hiFret === b.hiFret;

  /** The square under the pointer (clamped onto the neck), and whether it is really over one. */
  function cellAt(e: MouseEvent) {
    const r = svgEl.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const y = ((e.clientY - r.top) / r.height) * H;
    const s = clamp(Math.floor((y - TOP) / ROW_H) + 1, 1, N);
    const f = x < NUT_X ? 0 : clamp(Math.floor((x - NUT_X) / FRET_W) + 1, 1, frets);
    const over = x >= LABEL_W && x < W - RIGHT && y >= TOP && y < TOP + NECK_H;
    return { s, f, over };
  }

  function grab(e: PointerEvent, kind: Handle) {
    if (locked || !box || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    svgEl.setPointerCapture(e.pointerId);
    const c = cellAt(e);
    drag = { kind, start: { ...box }, from: { s: c.s, f: c.f } };
    dragMoved = false;
    dragX = wrapX(e);
    hover = null;
    pick?.onHover(null);
  }

  function onMove(e: PointerEvent) {
    const c = cellAt(e);
    if (drag) {
      if (c.s !== drag.from.s || c.f !== drag.from.f) dragMoved = true;
      dragX = wrapX(e);
      const b = drag.start;
      let next: FretBox;
      let want: FretBox;
      if (drag.kind === 'move') {
        const ds = c.s - drag.from.s;
        const df = c.f - drag.from.f;
        want = { loString: b.loString + ds, hiString: b.hiString + ds, loFret: b.loFret + df, hiFret: b.hiFret + df };
        next = shiftBox(b, ds, df, tuning, frets);
      } else {
        want = { ...b };
        if (drag.kind.includes('w')) want.loFret = Math.min(c.f, b.hiFret);
        if (drag.kind.includes('e')) want.hiFret = Math.max(c.f, b.loFret);
        if (drag.kind.includes('n')) want.loString = Math.min(c.s, b.hiString);
        if (drag.kind.includes('s')) want.hiString = Math.max(c.s, b.loString);
        next = stepToward(b, want, tuning, frets);
      }
      showBlocks(next, want, drag.kind === 'move');
      if (box && !same(next, box)) onBoxChange(next);
      return;
    }
    pick?.onHover(c.over ? { string: c.s, fret: c.f } : null);
    if (locked || !c.over) {
      hover = null;
      return;
    }
    hover = { s: c.s, f: c.f, x: wrapX(e) };
  }

  function release() {
    if (drag && dragMoved) eatClick = true;
    drag = null;
    dragX = null;
    blocked = null;
  }

  const ARROWS: Record<string, [number, number]> = {
    ArrowLeft: [0, -1],
    ArrowRight: [0, 1],
    ArrowUp: [-1, 0],
    ArrowDown: [1, 0],
  };

  function onKey(e: KeyboardEvent) {
    const d = ARROWS[e.key];
    if (locked || !box || !d) return;
    e.preventDefault();
    const [ds, df] = d;
    const grow = e.shiftKey && resizable;
    const want = grow
      ? { ...box, hiString: box.hiString + ds, hiFret: box.hiFret + df }
      : { loString: box.loString + ds, hiString: box.hiString + ds, loFret: box.loFret + df, hiFret: box.hiFret + df };
    const next = grow ? stepToward(box, want, tuning, frets) : shiftBox(box, ds, df, tuning, frets);
    showBlocks(next, want, !grow);
    clearTimeout(blockedTimer);
    if (blocked) blockedTimer = setTimeout(() => (blocked = null), 2000);
    if (!same(next, box)) onBoxChange(next);
  }

  /** Where to draw the blocks, in viewBox units, and the note explaining them. */
  let blockView = $derived.by(() => {
    if (!blocked || locked) return null;
    const strips = blocked.blocks.map(({ added }) => {
      const x0 = Math.min(...added.map((c) => fx(c.fret)));
      const x1 = Math.max(...added.map((c) => fx(c.fret) + fw(c.fret)));
      const y0 = Math.min(...added.map((c) => sy(c.string)));
      const y1 = Math.max(...added.map((c) => sy(c.string) + ROW_H));
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    });
    const repeats = blocked.blocks.flatMap((b) => b.repeats);
    const labels = [...new Set(repeats.map((g) => pitchLabel(g[0].midi)))];
    const list =
      labels.length > 2
        ? `${labels.slice(0, -1).join(', ')}, and ${labels.at(-1)}`
        : labels.join(' and ');
    const s0 = strips[0];
    return {
      strips,
      repeats,
      title: `${blocked.move ? 'Moving' : 'Growing'} this way is invalid`,
      body: `Resulting box would have more than one copy of ${list}`,
      // Under the board, centred on the first blocked strip, kept clear of the sides.
      left: Math.min(80, Math.max(20, ((s0.x + s0.w / 2) / W) * 100)),
    };
  });
  const cellCenter = (c: { string: number; fret: number }) => ({
    x: fx(c.fret) + fw(c.fret) / 2,
    y: sy(c.string) + ROW_H / 2,
  });

  /** The square whose tooltip shows: the one under the pointer, else the marked one. */
  let tipCell = $derived(hover ?? (mark ? { s: mark.string, f: mark.fret, x: null } : null));
  let tip = $derived.by(() => {
    const c = tipCell;
    if (!c || drag || locked) return null;
    const st = cells[cellKey(c.s, c.f)];
    const midi = pitchAt(c.s, c.f, tuning);
    const line = (st: CellStats | undefined) =>
      st?.n
        ? `${npm(st.meanMs)} notes/min · ${acc(st.errorRate)} accuracy · ${st.n} ${st.n === 1 ? 'try' : 'tries'}`
        : NO_TRIES;
    const names = [SHARP_NAMES, FLAT_NAMES].map((l) => l[mod12(midi)]);
    return {
      title: `${noteName(c.s, c.f)} (${Math.floor(midi / 12) - 1})`,
      body: drawSplit(c.s, c.f) ? names.map((n) => `${n}: ${line(spelled[spelledKey(c.s, c.f, n)])}`) : [line(st)],
      ...c,
    };
  });
</script>

<div class="board" class:still bind:this={wrapEl}>
  <!-- Clicking a square (pick) is a pointer shortcut that pins what hovering already shows. -->
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
  <svg
    bind:this={svgEl}
    viewBox={`0 0 ${W} ${H}`}
    style:width={still ? '100%' : `${Math.min(100, (100 * W) / MAX_H_W)}%`}
    class:dragging={drag}
    onpointermove={onMove}
    onpointerup={release}
    onpointercancel={release}
    onpointerleave={() => {
      hover = null;
      pick?.onHover(null);
    }}
    onclick={(e) => {
      if (eatClick) {
        eatClick = false;
        return;
      }
      if (!pick) return;
      const c = cellAt(e);
      pick.onClick(c.over ? { string: c.s, fret: c.f } : null);
    }}
    class:picking={pick}
    data-picks={pick ? '' : undefined}
    role="group"
    aria-label={`Fretboard, open string to fret ${frets}, colored by ${colorBy === 'speed' ? 'notes per minute' : 'accuracy'}${split ? ', black keys split into a sharp half and a flat half' : ''}`}
  >
    <defs>
      <!-- Rounds the corners of a split square's halves (the clipped group always spans the whole square). -->
      <clipPath id="cell-round" clipPathUnits="objectBoundingBox">
        <rect width="1" height="1" rx="0.1" ry="0.11" />
      </clipPath>
      <!-- With note names on, the strings stop short of each name instead of running through it. -->
      {#if names}
        <mask id="name-gaps" maskUnits="userSpaceOnUse" x="0" y="0" width={W} height={H}>
          <rect width={W} height={H} fill="white" />
          {#each strings as s}
            {#each fretList as f}
              {#if !drawSplit(s, f) && squareName(s, f)}
                <text x={fx(f) + fw(f) / 2} y={cells[cellKey(s, f)]?.n ? sy(s) + 11 : sy(s) + ROW_H / 2 + 4} class="name-gap"
                  >{squareName(s, f)}</text
                >
              {/if}
            {/each}
          {/each}
        </mask>
      {/if}
    </defs>

    <!-- Neck (the open-string column stays on the plain surface, left of the nut). -->
    <g aria-hidden="true">
      <rect x={NUT_X} y={TOP} width={frets * FRET_W} height={NECK_H} class="neck" />
      {#each markers as m}
        {#if DOUBLE.has(m)}
          <circle cx={fx(m) + FRET_W / 2} cy={TOP + inlayRows * ROW_H} r="5" class="inlay" />
          <circle cx={fx(m) + FRET_W / 2} cy={TOP + (N - inlayRows) * ROW_H} r="5" class="inlay" />
        {:else}
          <circle cx={fx(m) + FRET_W / 2} cy={TOP + NECK_H / 2} r="5" class="inlay" />
        {/if}
      {/each}
      {#each markers as m}
        {#if DOUBLE.has(m)}
          <circle cx={fx(m) + FRET_W / 2 - 5} cy={DOTS_H / 2 + 1} r="3" class="top-dot" />
          <circle cx={fx(m) + FRET_W / 2 + 5} cy={DOTS_H / 2 + 1} r="3" class="top-dot" />
        {:else}
          <circle cx={fx(m) + FRET_W / 2} cy={DOTS_H / 2 + 1} r="3" class="top-dot" />
        {/if}
      {/each}
      {#each fretList.slice(1) as f}
        <line x1={fx(f) + FRET_W} x2={fx(f) + FRET_W} y1={TOP} y2={TOP + NECK_H} class="wire" />
      {/each}
      <g mask={names ? 'url(#name-gaps)' : undefined}>
        {#each strings as s}
          <line
            x1={LABEL_W}
            x2={W - RIGHT}
            y1={sy(s) + ROW_H / 2}
            y2={sy(s) + ROW_H / 2}
            class="string"
            stroke-width={0.9 + (64 - pitchAt(s, 0, tuning)) * 0.0625}
          />
        {/each}
      </g>
      {#each strings as s}
        <text x={LABEL_W / 2} y={sy(s) + ROW_H / 2 + 4} class="sname">{stringName(s)}</text>
      {/each}
      <rect x={NUT_X - 2.5} y={TOP} width="5" height={NECK_H} class="nut" />

      <!-- Squares. -->
      {#each strings as s}
        {#each fretList as f}
          {@const st = cells[cellKey(s, f)]}
          {@const k = heatPos(st)}
          {@const hf = k != null ? fillAt(k) : null}
          {@const faint = k != null && st.n < FILL_TRIES}
          {@const dark = !!hf && !faint && hf.bgInk}
          {@const cx = fx(f) + fw(f) / 2}
          {@const pad = box && inBox(box, s, f) ? BOX_PAD : CELL_PAD}
          {#if drawSplit(s, f)}
            {@const hv = halves(s, f, pad)}
            <g class="cell split" data-cell={cellKey(s, f)}>
              {#each hv.sides as side, i}
                {@const hst = spelled[spelledKey(s, f, side.name)]}
                {@const hk = heatPos(hst)}
                {@const hhf = hk != null ? fillAt(hk) : null}
                {@const hfaint = hk != null && hst.n < FILL_TRIES}
                {@const hdark = !!hhf && !hfaint && hhf.bgInk}
                <g
                  class="half"
                  class:faint={hfaint}
                  data-half={spelledKey(s, f, side.name)}
                >
                  {#if hk != null}
                    <g clip-path={pad === CELL_PAD ? 'url(#cell-round)' : undefined}>
                      <rect x={hv.box.x} y={hv.box.y} width={hv.box.w} height={hv.box.h} fill="none" />
                      <polygon points={side.points} style:fill={hhf?.fill} fill-opacity={hfaint ? FAINT_OPACITY : 1} />
                    </g>
                  {/if}
                  {#if names && spelling !== 'natural'}
                    <text {...side.text.name} class="name half-name" class:on-fill={hk != null} class:dark={hdark}>{side.name}</text>
                  {/if}
                  {#if hst?.n}
                    <text {...side.text.time} class="time half-time" class:on-fill={hk != null} class:dark={hdark}>{npm(hst.meanMs)}</text>
                    <text {...side.text.err} class="err half-err" class:on-fill={hk != null} class:dark={hdark}>{acc(hst.errorRate)}</text>
                  {/if}
                </g>
              {/each}
            </g>
          {:else}
          {@const label = names ? squareName(s, f) : ''}
          <g class="cell" class:faint data-cell={cellKey(s, f)}>
            {#if k != null}
              <rect
                x={fx(f) + pad}
                y={sy(s) + pad}
                width={fw(f) - 2 * pad}
                height={ROW_H - 2 * pad}
                rx={pad === CELL_PAD ? 4 : 0}
                style:fill={hf?.fill}
                fill-opacity={faint ? FAINT_OPACITY : 1}
              />
            {/if}
            {#if label}
              <text x={cx} y={st?.n ? sy(s) + 11 : sy(s) + ROW_H / 2 + 4} class="name" class:on-fill={k != null} class:dark
                >{label}</text
              >
            {/if}
            {#if st?.n}
              <text x={cx} y={sy(s) + (label ? 25 : 19)} class="time" class:on-fill={k != null} class:dark>{npm(st.meanMs)}</text>
              <text x={cx} y={sy(s) + (label ? 35 : 32)} class="err" class:on-fill={k != null} class:dark>{acc(st.errorRate)}</text>
            {/if}
          </g>
          {/if}
        {/each}
      {/each}

      {#if flash}
        {@const [fs, ff] = flash.key.split(':').map(Number)}
        {#key flash.seq}
          <rect x={fx(ff) + 1} y={sy(fs) + 1} width={fw(ff) - 2} height={ROW_H - 2} rx="5" class="flash" />
        {/key}
      {/if}

      <!-- Fret numbers. -->
      {#each fretList as f}
        <text x={fx(f) + fw(f) / 2} y={TOP + NECK_H + 16} class="fnum" class:marker={MARKERS.has(f)}>{f}</text>
      {/each}
    </g>

    <!-- The practice box. -->
    {#if box && pick}
      <g class="box picked" class:preview={!pick.kept} aria-hidden="true">
        {#if pick.kept && !locked}
          <!-- Dragging the kept box is a pointer shortcut for clicking where it should go. -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <rect x={bx} y={by} width={bw} height={bh} rx="6" class="box-area" onpointerdown={(e) => grab(e, 'move')} />
        {/if}
        <rect x={bx} y={by} width={bw} height={bh} rx="6" class="box-line" />
      </g>
      {#if mark}
        <rect x={fx(mark.fret) + 1} y={sy(mark.string) + 1} width={fw(mark.fret) - 2} height={ROW_H - 2} rx="5" class="mark" aria-hidden="true" />
      {/if}
    {:else if box}
    <g
      class="box"
      class:locked
      role="button"
      tabindex={locked ? -1 : 0}
      aria-roledescription="practice box"
      aria-label={`Practice box: ${box.loFret === box.hiFret ? `fret ${box.loFret}` : `frets ${box.loFret} to ${box.hiFret}`}, strings ${box.loString} to ${box.hiString}, ${noteCount} notes.${locked ? '' : resizable ? ' Arrow keys move it; Shift and arrow keys resize it.' : ai(' Arrow keys move it.')}`}
      onkeydown={onKey}
      onpointerdown={(e) => {
        const h = (e.target as Element).getAttribute('data-h') as Handle | null;
        if (h) grab(e, h);
      }}
    >
      <rect x={bx} y={by} width={bw} height={bh} rx="6" class="box-area" data-h="move" />
      <rect x={bx} y={by} width={bw} height={bh} rx="6" class="box-line" />
      {#if !locked && resizable}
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
    {/if}

    <!-- What stopped the box: the squares that would repeat a pitch. -->
    {#if blockView}
      <g class="blocks" aria-hidden="true">
        {#each blockView.strips as r}
          <rect x={r.x + 1} y={r.y + 1} width={r.w - 2} height={r.h - 2} rx="5" class="strip" />
        {/each}
        {#each blockView.repeats as group}
          {#each group.slice(1) as c}
            {@const a = cellCenter(group[0])}
            {@const b = cellCenter(c)}
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} class="link" />
          {/each}
        {/each}
        {#each blockView.repeats as group}
          {#each group as c}
            <rect
              x={fx(c.fret) + 2}
              y={sy(c.string) + 2}
              width={fw(c.fret) - 4}
              height={ROW_H - 4}
              rx="4"
              class="twin"
              data-twin={cellKey(c.string, c.fret)}
            />
            <text x={fx(c.fret) + fw(c.fret) / 2} y={sy(c.string) + ROW_H / 2 + 4.5} class="twin-name">{pitchLabel(c.midi)}</text>
          {/each}
        {/each}
      </g>
    {/if}
  </svg>

  {#if blockView && !still}
    <div class="tip block-tip" style:left={`${blockView.left}%`} role="status">
      <strong>{blockView.title}</strong>
      <span>{blockView.body}</span>
    </div>
  {/if}

  {#if boxTip && box && (drag ? dragX != null : (hover || boxHovered) && !pick?.kept)}
    {@const at = drag
      ? tipPlace(dragX!, box.loString, box.hiString)
      : hover
        ? tipPlace(hover.x, hover.s, hover.s)
        : tipPlace(columnX(box.loFret, box.hiFret), box.loString, box.hiString)}
    <div class="tip" class:below={at.below} style:left={at.left} style:top={at.top} bind:clientWidth={tipW} role="tooltip">
      {@render boxTip()}
    </div>
  {:else if tip}
    {@const at = tipPlace(tip.x ?? columnX(tip.f, tip.f), tip.s, tip.s)}
    <div
      class="tip"
      class:stack={tip.body.length > 1}
      class:below={at.below}
      style:left={at.left}
      style:top={at.top}
      bind:clientWidth={tipW}
      role="tooltip"
    >
      <strong>{tip.title}</strong>
      {#each tip.body as b}<span>{b}</span>{/each}
    </div>
  {/if}
</div>

{#if !still}
<div class="legend" aria-label={LEGEND[colorBy].title}>
  <span class="legend-title">{LEGEND[colorBy].title}</span>
  <!-- Worst on the left, best on the right. -->
  <span class="ramp">
    <span class="bar" style:background={heatCss(theme.heat, 17)}></span>
    <span class="ticks">
      {#each LEGEND[colorBy].ticks as t, i}
        <span class="lab" style:left="{(100 * i) / (LEGEND[colorBy].ticks.length - 1)}%">{t}{LEGEND[colorBy].unit}</span>
      {/each}
    </span>
  </span>
  <span class="swatch-cell none">
    <span class="swatch faint" style:background={fillAt(0.5).fill} style:opacity={FAINT_OPACITY}></span>
    <span class="lab">&lt;{FILL_TRIES} tries</span>
  </span>
  <span class="swatch-cell none">
    <span class="swatch empty"></span>
    <span class="lab">{NO_TRIES}</span>
  </span>
  {#if split}
    <span class="swatch-cell none split-key">
      <svg viewBox="0 0 40 20" class="split-swatch" aria-hidden="true">
        <polygon points="0,0 12.5,0 25.5,20 0,20" style:fill={fillAt(0.7).fill} />
        <polygon points="15.5,0 40,0 40,20 28.5,20" style:fill={fillAt(0.2).fill} />
      </svg>
      <span class="lab">♯ \♭</span>
    </span>
  {/if}
</div>
{/if}

<style>
  .board {
    position: relative;
  }
  svg {
    display: block;
    width: 100%;
    height: auto;
    margin: 0 auto;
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
    fill: var(--bg-color);
  }
  .top-dot {
    fill: var(--sub-color);
  }
  .wire {
    stroke: var(--bg-color);
    stroke-width: 1.5;
  }
  .string {
    stroke: var(--sub-color);
  }
  /* A name's shape in the strings' mask, with a margin round it (matches .name). */
  .name-gap {
    font-size: 10px;
    font-weight: 600;
    text-anchor: middle;
    fill: black;
    stroke: black;
    stroke-width: 6;
    stroke-linejoin: round;
  }
  .nut {
    fill: var(--sub-color);
  }
  .sname {
    fill: var(--ink-2);
    font-size: 12px;
    font-weight: 600;
    text-anchor: middle;
  }
  /* Smaller than a whole square's text (more specific than .name, .time, .err below). */
  .half .half-name,
  .half .half-err {
    font-size: 8.5px;
  }
  .half .half-time {
    font-size: 11px;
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
    fill: var(--text-color);
  }
  .on-fill.dark {
    fill: var(--bg-color);
  }
  .flash {
    fill: none;
    stroke: var(--text-color);
    stroke-width: 3;
    pointer-events: none;
    animation: flash 0.9s ease-out forwards;
  }
  .mark {
    fill: none;
    stroke: var(--text-color);
    stroke-width: 2;
    pointer-events: none;
  }
  .still .flash {
    animation: none;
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
  .picking {
    cursor: pointer;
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
  /* Dimmed toward the background but solid, so the squares under it don't show through. */
  .box.preview .box-line {
    stroke: color-mix(in oklab, var(--accent) 55%, var(--bg-color));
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
  .blocks {
    pointer-events: none;
  }
  .strip {
    fill: var(--bad-soft);
    stroke: var(--bad);
    stroke-width: 2;
    stroke-dasharray: 5 4;
  }
  .link {
    stroke: var(--bad-ink);
    stroke-width: 2.5;
    stroke-dasharray: 4 3;
    stroke-linecap: round;
  }
  .twin {
    fill: color-mix(in oklab, var(--error-color) 35%, var(--bg-color));
    stroke: var(--bad-ink);
    stroke-width: 2.5;
    animation: twin-pulse 1.1s ease-in-out infinite alternate;
  }
  @keyframes twin-pulse {
    from {
      stroke-opacity: 1;
    }
    to {
      stroke-opacity: 0.45;
    }
  }
  .twin-name {
    fill: var(--text-color);
    font-size: 13px;
    font-weight: 700;
    text-anchor: middle;
  }
  @media (prefers-reduced-motion: reduce) {
    .twin {
      animation: none;
    }
  }
  .tip.block-tip {
    top: 100%;
    transform: translate(-50%, 6px);
    border-color: var(--bad);
  }
  /* One line off the neck (see tipPlace): on its top edge, over the position dots, or under the fret numbers. */
  .tip {
    position: absolute;
    transform: translate(-50%, calc(-100% - 2px));
    background: var(--surface-3);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 0.2rem 0.6rem;
    font-size: 0.82rem;
    display: flex;
    align-items: baseline;
    gap: 0.1rem 0.6rem;
    pointer-events: none;
    white-space: nowrap;
    z-index: 2;
    box-shadow: 0 4px 16px color-mix(in srgb, var(--bg-color) 60%, transparent);
  }
  .tip.below {
    transform: translate(-50%, 2px);
  }
  .tip.stack,
  .tip.block-tip {
    flex-direction: column;
    align-items: start;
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
    flex-direction: column;
    gap: 0.15rem;
    width: 20rem;
    max-width: 100%;
  }
  .bar {
    height: 0.7rem;
    border-radius: 3px;
  }
  /* Tick labels under the bar: the ends flush with its edges, the rest centered. */
  .ticks {
    position: relative;
    height: 1.2em;
  }
  .ticks .lab {
    position: absolute;
    top: 0;
    transform: translateX(-50%);
  }
  .ticks .lab:first-child {
    transform: none;
  }
  .ticks .lab:last-child {
    transform: translateX(-100%);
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
  .swatch.faint {
    width: 1.6rem;
  }
  .swatch.empty {
    width: 1.6rem;
    background: var(--surface-2);
    border: 1px dashed var(--axis);
  }
  .lab {
    font-variant-numeric: tabular-nums;
  }
  .split-swatch {
    width: 1.6rem;
    height: 0.8rem;
    border-radius: 3px;
  }
</style>
