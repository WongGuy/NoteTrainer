<script lang="ts">
  // A still life of the app's parts in the current colors, above the theme
  // choices in Settings: a corner of the real fretboard, the real note lane, a chart and a few
  // controls. They read the same theme variables as everywhere else, so the
  // preview follows every color change as it happens; nothing in it can be used.
  // The chart and controls copy RoundResults and the pages' styles, so keep them
  // in step when those change.
  import { ai } from '../../../shared/ai';
  import { STANDARD_TUNING, cellKey, pitchAt, spelledKey, type CellStats, type FretBox } from '../../../shared/fretboard';
  import { FLAT_NAMES, SHARP_NAMES, mod12 } from '../../../shared/theory';
  import { drillSettings } from '../lib/settings.svelte';
  import Fretboard from './Fretboard.svelte';
  import NoteLane from './NoteLane.svelte';
  import Meter from './Meter.svelte';

  // --- Fretboard: open strings to fret 5, the user's own board settings. ---
  let cfg = $derived(drillSettings().fretboard);
  const box: FretBox = { loString: 2, hiString: 5, loFret: 1, hiFret: 4 };
  /** Growing the box to fret 5 would repeat C4 (G string, fret 5; B string, fret 1). */
  const still = { block: { want: { ...box, hiFret: 5 }, move: false } };
  const flash = { key: cellKey(4, 3), seq: 1 };
  // Mean ms per note and error rate for each level, best first (spread along the heat gradient).
  const MS = [680, 860, 1090, 1330, 1710, 2400, 4000];
  const ERR = [0, 0.03, 0.08, 0.15, 0.25, 0.4, 0.6];
  /** Heat step per square ("string:fret"), every step somewhere; few tries on some. */
  const STEP: Record<string, number> = {
    '2:1': 2, '2:2': 0, '2:3': 1, '2:4': 2,
    '3:1': 3, '3:2': 1, '3:3': 3, '3:4': 0,
    '4:1': 4, '4:2': 2, '4:3': 4, '4:4': 5,
    '5:1': 5, '5:2': 3, '5:3': 6, '5:4': 4,
    '1:0': 1, '1:3': 3, '6:3': 5, '6:5': 2,
  };
  const FEW = new Set(['4:3', '6:5']);
  const stat = (k: number, few: boolean, nudge = 0): CellStats => ({
    n: few ? 8 : 30,
    meanMs: MS[Math.min(6, k + nudge)],
    errorRate: ERR[Math.min(6, k + nudge)],
  });
  const cells: Record<string, CellStats> = {};
  const spelled: Record<string, CellStats> = {};
  for (const [key, k] of Object.entries(STEP)) {
    const few = FEW.has(key);
    cells[key] = stat(k, few);
    const [s, f] = key.split(':').map(Number);
    const pc = mod12(pitchAt(s, f, STANDARD_TUNING));
    const sharp = SHARP_NAMES[pc];
    const flat = FLAT_NAMES[pc];
    spelled[spelledKey(s, f, sharp)] = stat(k, few);
    if (flat !== sharp) spelled[spelledKey(s, f, flat)] = stat(k, few, 2);
  }

  // --- Note lane: the current note with its second tone asked, the rest queued. ---
  const QUEUE = ['B♭', 'E♭', 'A♭', 'D♭', 'G♭', 'B'].map((root, id) => ({ id, root, tones: ['1', '3', '5'] }));

  // --- Chart: notes per minute over a session (RoundResults.svelte's look). ---
  const CW = 320;
  const CH = 150;
  const M = { top: 8, right: 22, bottom: 22, left: 30 };
  const PLOT_BOTTOM = CH - M.bottom;
  const MAX = 60;
  const TICKS = [0, 20, 40, 60];
  const AVG = [22, 30, 35, 38, 41, 42, 44, 45, 47, 48];
  const RECENT = [22, 38, 44, 36, 52, 40, 55, 46, 58, 50];
  /** Wrong notes per sample (each run of misses in the sample it ended), on its own axis on the right. */
  const STREAK = [0, 0, 1, 0, 0, 3, 2, 0, 1, 0];
  const STREAK_MAX = 3;
  const HOVER = 6;
  const cx = (i: number) => M.left + (i * (CW - M.left - M.right)) / (AVG.length - 1);
  const cy = (v: number) => M.top + (1 - v / MAX) * (PLOT_BOTTOM - M.top);
  const cys = (n: number) => M.top + (1 - n / STREAK_MAX) * (PLOT_BOTTOM - M.top);
  const xMark = (x: number, y: number, r: number) => `M${x - r},${y - r}L${x + r},${y + r}M${x + r},${y - r}L${x - r},${y + r}`;
  const path = (vs: number[]) => vs.map((v, i) => `${i ? 'L' : 'M'}${cx(i)},${cy(v)}`).join(' ');
</script>

<div class="preview" aria-hidden="true">
  <div class="board">
    <Fretboard
      {box}
      onBoxChange={() => {}}
      {cells}
      {spelled}
      split={cfg.splitSpellings ?? false}
      colorBy={cfg.colorBy}
      showNames={cfg.showNames}
      spelling={cfg.spelling}
      {flash}
      frets={5}
      {still}
    />
  </div>

  <div class="side">
    <NoteLane queue={QUEUE} toneIdx={1} />

    <svg class="chart" viewBox={`0 0 ${CW} ${CH}`}>
      {#each TICKS as t}
        <line class="grid" x1={M.left} x2={CW - M.right} y1={cy(t)} y2={cy(t)} />
        <text class="axis" x={M.left - 6} y={cy(t) + 4} text-anchor="end">{t}</text>
      {/each}
      {#each Array.from({ length: STREAK_MAX + 1 }, (_, n) => n) as n}
        <text class="axis" x={CW - M.right + 6} y={cys(n) + 4}>{n}</text>
      {/each}
      <line class="base" x1={M.left} x2={CW - M.right} y1={PLOT_BOTTOM} y2={PLOT_BOTTOM} />
      {#each AVG as _, i}
        {#if i % 3 === 0 || i === AVG.length - 1}
          <text class="axis" x={cx(i)} y={CH - 4} text-anchor="middle">{(i + 1) * 6}</text>
        {/if}
      {/each}
      <line class="cross" x1={cx(HOVER)} x2={cx(HOVER)} y1={M.top} y2={PLOT_BOTTOM} />
      <path class="line recent" d={path(RECENT)} />
      <path class="line avg" d={path(AVG)} />
      <circle class="dot recent" cx={cx(HOVER)} cy={cy(RECENT[HOVER])} r="4" />
      <circle class="dot avg" cx={cx(HOVER)} cy={cy(AVG[HOVER])} r="4.5" />
      {#each STREAK as n, i}
        {#if n}<path class="miss" d={xMark(cx(i), cys(n), i === HOVER ? 5 : 3.5)} />{/if}
      {/each}
    </svg>
  </div>

  <div class="controls">
    <button class="primary" tabindex="-1">{ai('Start')}</button>
    <span class="seg">
      <button tabindex="-1">1</button>
      <button tabindex="-1" class="sel">3</button>
      <button tabindex="-1">5</button>
    </span>
    <button class="danger" tabindex="-1">{ai('Delete')}</button>
    <span class="switch on"></span>
    <span class="switch"></span>
    <span class="field">C E G<span class="caret"></span></span>
    <kbd>⎵</kbd>
    <span class="fb ok">✓</span>
    <span class="fb bad">✗</span>
    <span class="dots"><i class="dot"></i><i class="dot on"></i><i class="dot err"></i></span>
    <Meter levelDb={-18} gateDb={-50} width={90} />
    <Meter levelDb={-1} gateDb={-50} width={90} />
  </div>
</div>

<style>
  .preview {
    display: grid;
    grid-template-columns: 1fr;
    gap: 1.5rem;
    padding: 1.25rem;
    border: 0.15rem solid var(--sub-alt-color);
    border-radius: var(--roundness);
    pointer-events: none;
    user-select: none;
  }
  @media (min-width: 768px) {
    .preview {
      grid-template-columns: 5fr 6fr;
      align-items: center;
    }
  }
  .chart {
    display: block;
    width: 100%;
    height: auto;
  }
  .side {
    display: grid;
    gap: 1rem;
  }

  /* Chart (RoundResults.svelte). */
  .grid {
    stroke: var(--grid);
    stroke-width: 1;
  }
  .base {
    stroke: var(--axis);
    stroke-width: 1;
  }
  .axis {
    fill: var(--ink-3);
    font-size: 11px;
    font-family: var(--mono);
  }
  .line {
    fill: none;
    stroke-width: 2;
    stroke-linejoin: round;
    stroke-linecap: round;
  }
  .line.avg {
    stroke: var(--accent);
  }
  .line.recent {
    stroke: var(--ink-3);
  }
  .dot {
    stroke: var(--surface);
    stroke-width: 2;
  }
  .dot.avg {
    fill: var(--accent);
  }
  .dot.recent {
    fill: var(--ink-2);
  }
  .miss {
    fill: none;
    stroke: var(--bad-ink);
    stroke-width: 2;
    stroke-linecap: round;
  }
  .cross {
    stroke: var(--ink-2);
    stroke-width: 1;
  }

  /* Controls: the global button styles, plus copies of the page-local ones. */
  .controls {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem 1rem;
  }
  /* FretboardPage's .seg. */
  .seg {
    display: inline-flex;
    background: var(--sub-alt-color);
    border-radius: var(--roundness);
    padding: 0 0.6rem;
  }
  .seg button {
    background: transparent;
    color: var(--sub-color);
    font-size: 0.9rem;
    padding: 0.75em 0.7em;
  }
  .seg button.sel {
    background: transparent;
    color: var(--main-color);
  }
  .switch {
    position: relative;
    width: 2rem;
    height: 1.1rem;
    border-radius: 999px;
    background: var(--sub-alt-color);
  }
  .switch::before {
    content: '';
    position: absolute;
    top: 0.15rem;
    left: 0.15rem;
    width: 0.8rem;
    height: 0.8rem;
    border-radius: 50%;
    background: var(--sub-color);
  }
  .switch.on {
    background: var(--main-color);
  }
  .switch.on::before {
    transform: translateX(0.9rem);
    background: var(--bg-color);
  }
  .field {
    display: inline-flex;
    align-items: center;
    padding: 0.5em;
    border-radius: var(--roundness);
    color: var(--text-color);
    background: var(--sub-alt-color);
    white-space: pre;
  }
  .caret {
    width: 2px;
    height: 1.2em;
    margin-left: 1px;
    border-radius: 1px;
    background: var(--caret-color);
    animation: blink 1s steps(1) infinite;
  }
  @keyframes blink {
    50% {
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .caret {
      animation: none;
    }
  }
  /* DrillStage's .fb, at its .detected size. */
  .fb {
    font-size: 1.8rem;
    line-height: 1;
  }
  .fb.ok {
    color: var(--good-ink);
  }
  .fb.bad {
    color: var(--bad-ink);
  }
  .dots {
    display: inline-flex;
    gap: 0.5rem;
  }
  .dots .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--ink-3);
  }
  .dots .dot.on {
    background: var(--good);
  }
  .dots .dot.err {
    background: var(--bad);
  }
</style>
