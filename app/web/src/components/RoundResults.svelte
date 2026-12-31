<script lang="ts">
  // A finished round, laid out like a typing test's results: speed and
  // accuracy big on the left, speed over the round beside them, a row of smaller
  // stats under both, and the notes asked in order behind a toggle (hidden for
  // each new result).
  import { ai } from '../../../shared/ai';
  import type { Snippet } from 'svelte';
  import type { RoundSummary } from '../../../shared/fretboard';
  import { isOpenEnded, type RoundLimit } from '../../../shared/types';
  import { pcName } from '../../../shared/theory';
  import { niceCeil } from '../lib/axis';
  import NoteBreakdown from './NoteBreakdown.svelte';

  let {
    result,
    details,
    outsideWord,
    countsTitle,
    historyTitle = 'note history',
    historyToggle = 'Toggle note history',
    byNote = false,
    children,
  }: {
    result: RoundSummary & { limit: RoundLimit; early: boolean; activeMs: number };
    /** What the round was played with, a line each. */
    details: string[];
    /** A right note that didn't count, e.g. "outside the box". Missing: the drill has none, and they aren't shown. */
    outsideWord?: string;
    /** What the note counts are. */
    countsTitle: string;
    /** Over the history, and what its button does. */
    historyTitle?: string;
    historyToggle?: string;
    /** A switch between the chart over time and a bar per note asked. */
    byNote?: boolean;
    /** More stats, under the row of small ones. */
    children?: Snippet;
  } = $props();

  const secs = (ms: number | null | undefined) => (ms == null ? '–' : (ms / 1000).toFixed(2));
  const pct = (r: number | null) => (r == null ? '–' : `${Math.round(r * 100)}%`);
  /** Seconds below two minutes ("42s"), m:ss above. */
  const clock = (s: number) => (s < 120 ? `${s}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);

  let showHistory = $state(false);
  let showNotes = $state(false);

  // ---- Chart -------------------------------------------------------------
  const W = 860;
  const M = { top: 12, right: 48, left: 54 };
  const PLOT_BOTTOM = 204;
  const LABEL_Y = PLOT_BOTTOM + 22;
  const H = LABEL_Y + 6;

  let pts = $derived(result.chart);
  let niceMax = $derived(niceCeil(Math.max(10, ...pts.map((p) => Math.max(p.avg, p.recent)))));
  let ticks = $derived([0, 0.25, 0.5, 0.75, 1].map((f) => f * niceMax));
  let labelEvery = $derived(Math.max(1, Math.ceil(pts.length / 15)));
  // Misses get their own axis on the right: each run of misses is one mark, as tall as the run.
  let streakMax = $derived(Math.max(1, ...pts.map((p) => p.wrong)));
  let streakTicks = $derived.by(() => {
    const step = Math.ceil(streakMax / 5);
    return Array.from({ length: Math.floor(streakMax / step) + 1 }, (_, i) => i * step);
  });

  const x = (i: number) =>
    M.left + (pts.length <= 1 ? (W - M.left - M.right) / 2 : (i * (W - M.left - M.right)) / (pts.length - 1));
  const y = (v: number) => M.top + (1 - v / niceMax) * (PLOT_BOTTOM - M.top);
  const ys = (n: number) => M.top + (1 - n / streakMax) * (PLOT_BOTTOM - M.top);
  /** A rotated cross centered on (cx, cy). */
  const cross = (cx: number, cy: number, r: number) =>
    `M${cx - r},${cy - r}L${cx + r},${cy + r}M${cx + r},${cy - r}L${cx - r},${cy + r}`;
  /** A smooth line through the samples that never overshoots them (monotone cubic). */
  function line(key: 'avg' | 'recent'): string {
    const P = pts.map((p, i) => [x(i), y(p[key])] as const);
    if (P.length < 3) return P.map(([px, py], i) => `${i ? 'L' : 'M'}${px},${py}`).join(' ');
    const d = P.slice(1).map(([px, py], i) => (py - P[i][1]) / (px - P[i][0]));
    const m = P.map((_, i) => {
      if (i === 0) return d[0];
      if (i === P.length - 1) return d[i - 1];
      // Samples are evenly spaced: the harmonic mean of the slopes either side (0 at a peak).
      return d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]);
    });
    const f = (v: number) => v.toFixed(1);
    let out = `M${f(P[0][0])},${f(P[0][1])}`;
    for (let i = 1; i < P.length; i++) {
      const h = (P[i][0] - P[i - 1][0]) / 3;
      out += ` C${f(P[i - 1][0] + h)},${f(P[i - 1][1] + m[i - 1] * h)} ${f(P[i][0] - h)},${f(P[i][1] - m[i] * h)} ${f(P[i][0])},${f(P[i][1])}`;
    }
    return out;
  }

  let hover = $state<number | null>(null);
  function onMove(e: PointerEvent) {
    const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    let best = 0;
    for (let i = 1; i < pts.length; i++) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    hover = pts.length ? best : null;
  }

  // ---- History -----------------------------------------------------------
  function tip(n: RoundSummary['history'][number]): string {
    if (!n.done) return 'not played';
    const parts = [`${secs(n.ms)} s${n.interrupted ? ' (paused)' : ''}`];
    const wrong = n.misses.filter((m) => !m.outside).length;
    const outside = n.misses.length - wrong;
    if (wrong) parts.push(`${wrong} wrong`);
    if (outside) parts.push(`${outside} ${outsideWord}`);
    return parts.join(' · ');
  }
</script>

<div class="results" aria-live="polite">
  <div class="top">
    <div class="big">
      <div class="big-stat">
        <span class="k">notes/min</span>
        <span class="v num">{result.perMinute == null ? '–' : Math.round(result.perMinute)}</span>
      </div>
      <div class="big-stat">
        <span class="k">acc</span>
        <span class="v num">{pct(result.accuracy)}</span>
      </div>
    </div>

    <div class="chart">
      {#if byNote && pts.length}
        <div class="chart-head">
          <span class="seg small" role="group" aria-label={ai('Chart')}>
            <button
              class="over-time"
              class:sel={!showNotes}
              aria-pressed={!showNotes}
              aria-label={ai('Over Time')}
              data-tip={ai('Over Time')}
              onclick={() => (showNotes = false)}
            >
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 2v12h12M4.5 10.5l3-4 2.5 2.5 3.5-5" /></svg>
            </button>
            <button
              class="by-note"
              class:sel={showNotes}
              aria-pressed={showNotes}
              aria-label={ai('By Note')}
              data-tip={ai('By Note')}
              onclick={() => (showNotes = true)}
            >
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 2v12h12M5.5 11.5v-4M8.75 11.5v-7M12 11.5v-5.5" /></svg>
            </button>
          </span>
        </div>
      {/if}
      {#if pts.length === 0}
        <p class="muted empty">No notes played.</p>
      {:else if showNotes}
        <NoteBreakdown history={result.history} />
      {:else}
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label="Right notes per minute over the session, with wrong notes marked"
          onpointermove={onMove}
          onpointerleave={() => (hover = null)}
        >
          <text class="axis title" transform={`translate(12 ${(M.top + PLOT_BOTTOM) / 2}) rotate(-90)`} text-anchor="middle"
            >notes per minute</text
          >
          <text class="axis title" transform={`translate(${W - 10} ${(M.top + PLOT_BOTTOM) / 2}) rotate(90)`} text-anchor="middle"
            >errors in a row</text
          >
          {#each ticks as t}
            <line class="grid" x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} />
            <text class="axis" x={M.left - 8} y={y(t) + 4} text-anchor="end">{Math.round(t)}</text>
          {/each}
          {#each streakTicks as n}
            <text class="axis" x={W - M.right + 8} y={ys(n) + 4}>{n}</text>
          {/each}
          <line class="base" x1={M.left} x2={W - M.right} y1={PLOT_BOTTOM} y2={PLOT_BOTTOM} />
          {#each pts as p, i}
            {#if (i + 1) % labelEvery === 0 || i === pts.length - 1}
              <text class="axis" x={x(i)} y={LABEL_Y} text-anchor="middle">{clock(p.t).replace(/s$/, '')}</text>
            {/if}
          {/each}
          {#if hover != null}
            <line class="cross" x1={x(hover)} x2={x(hover)} y1={M.top} y2={PLOT_BOTTOM} />
          {/if}
          <path class="line recent" d={line('recent')} />
          <path class="line avg" d={line('avg')} />
          {#if hover != null}
            <circle class="dot recent" cx={x(hover)} cy={y(pts[hover].recent)} r="4" />
            <circle class="dot avg" cx={x(hover)} cy={y(pts[hover].avg)} r="4.5" />
          {/if}
          {#each pts as p, i}
            {#if p.wrong}<path class="miss" d={cross(x(i), ys(p.wrong), hover === i ? 5 : 3.5)} />{/if}
          {/each}
        </svg>
        {#if hover != null}
          {@const p = pts[hover]}
          <div class="tip" style:left={`${(x(hover) / W) * 100}%`}>
            <strong class="num">{clock(p.t)}</strong>
            <span class="num"><i class="sw avg"></i>average {Math.round(p.avg)}/min</span>
            <span class="num"><i class="sw recent"></i>burst {Math.round(p.recent)}/min</span>
            {#if p.wrong}<span class="num"><span class="x">✕</span>{p.wrong} wrong</span>{/if}
          </div>
        {/if}
        <!-- Hidden by a div: a table never gets shorter than its rows, so it would stretch the page. -->
        <div class="sr">
          <table>
            <caption>Speed over the session</caption>
            <thead><tr><th>Seconds</th><th>Average per minute</th><th>Recent per minute (about the last {result.window} s)</th><th>Wrong</th></tr></thead>
            <tbody>
              {#each pts as p}
                <tr><td>{p.t}</td><td>{Math.round(p.avg)}</td><td>{Math.round(p.recent)}</td><td>{p.wrong}</td></tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </div>
  </div>

  <div class="row">
    <div class="stat">
      <span class="k">session</span>
      <span class="sub"
        >{result.limit.goal === 'endless' || result.limit.goal === 'learn' || result.limit.goal === 'review'
          ? result.limit.goal
          : result.limit.goal === 'time'
            ? `${result.limit.length} min`
            : result.limit.goal === 'loops'
              ? result.limit.length === 1
                ? ai('1 loop')
                : ai(`${result.limit.length} loops`)
              : `${result.limit.length} notes`}</span
      >
      {#each details as d}<span class="sub">{d}</span>{/each}
    </div>
    <div class="stat">
      <span class="k">median</span>
      <span class="v num">{secs(result.medianMs)}s</span>
    </div>
    <div class="stat" title={countsTitle}>
      <span class="k">notes</span>
      <span class="v num" aria-label={`${result.right} right, ${result.wrong} wrong${outsideWord ? `, ${result.outside} ${outsideWord}` : ''}`}
        >{result.right}/{result.wrong}{outsideWord ? `/${result.outside}` : ''}</span
      >
    </div>
    <div class="stat" title="100% = same speed on all notes">
      <span class="k">consistency</span>
      <span class="v num">{result.consistency == null ? '–' : `${Math.round(result.consistency)}%`}</span>
    </div>
    <div class="stat">
      <span class="k">time</span>
      <span class="v num">{clock(Math.round(result.activeMs / 1000))}</span>
      {#if result.early && !isOpenEnded(result.limit)}<span class="sub muted">ended early</span>{/if}
    </div>
  </div>

  {@render children?.()}

  {#if showHistory}
    <div class="history">
      <span class="k">{historyTitle}</span>
      {#if result.history.length === 0}
        <p class="muted">No notes played.</p>
      {:else}
        <p class="notes">
          {#each result.history as n}
            <span class="note" class:missed={n.misses.length > 0} class:waiting={!n.done} data-tip={tip(n)} tabindex="-1"
              >{#if n.misses.length}<span class="misses"
                  >{#each n.misses as m}<span class:out={m.outside}>{m.outside ? n.name : pcName(m.midi)}</span>{/each}</span
                >{/if}{n.name}</span
            >
          {/each}
        </p>
      {/if}
    </div>
  {/if}

  <div class="actions">
    <button
      class="icon"
      aria-pressed={showHistory}
      aria-label={historyToggle}
      data-tip={historyToggle}
      onclick={() => (showHistory = !showHistory)}
    >
      <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true">
        <path d="M2 3.5h12M2 6.5h9M2 9.5h12M2 12.5h7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
      </svg>
    </button>
  </div>
</div>

<style>
  .results {
    width: 100%;
    text-align: left;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }
  .k {
    color: var(--ink-3);
    font-size: 0.95rem;
  }
  .top {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 1.5rem;
    align-items: center;
  }
  .big {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .big-stat {
    display: flex;
    flex-direction: column;
    line-height: 1;
  }
  .big-stat .k {
    font-size: 1.6rem;
  }
  .big-stat .v {
    font-size: 4rem;
    font-weight: 400;
    color: var(--accent-ink);
    margin-top: 0.15rem;
  }
  .chart {
    position: relative;
  }
  .chart-head {
    display: flex;
    justify-content: flex-end;
    margin-bottom: 0.4rem;
  }
  .chart-head button {
    position: relative;
    display: inline-flex;
  }
  .chart-head svg {
    width: 1.15rem;
    height: 1.15rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .empty {
    text-align: center;
  }
  .sw {
    display: inline-block;
    width: 14px;
    height: 2px;
    border-radius: 1px;
    vertical-align: middle;
    margin-right: 0.35rem;
  }
  .sw.avg {
    background: var(--accent);
  }
  .sw.recent {
    background: var(--ink-3);
  }
  .x {
    color: var(--bad-ink);
    font-size: 0.75rem;
    margin-right: 0.35rem;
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
  .base {
    stroke: var(--axis);
    stroke-width: 1;
  }
  .axis {
    fill: var(--ink-3);
    font-size: 11px;
    font-family: var(--mono);
  }
  .axis.title {
    font-family: inherit;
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
  .tip {
    position: absolute;
    top: 1.4rem;
    transform: translateX(-50%);
    background: var(--surface-3);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 0.4rem 0.6rem;
    display: flex;
    flex-direction: column;
    font-size: 0.8rem;
    pointer-events: none;
    white-space: nowrap;
    z-index: 1;
  }
  .row {
    display: flex;
    justify-content: space-between;
    gap: 1rem 2rem;
    flex-wrap: wrap;
  }
  .stat {
    display: flex;
    flex-direction: column;
  }
  .stat .v {
    font-size: 2rem;
    font-weight: 400;
    color: var(--accent-ink);
    line-height: 1.1;
  }
  .stat .sub {
    color: var(--accent-ink);
    font-size: 0.95rem;
    line-height: 1.35;
  }
  .stat .sub.muted {
    color: var(--ink-3);
    font-size: 0.8rem;
  }
  .history {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }
  .notes {
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem 0.9rem;
    font-family: var(--mono);
    font-size: 1.15rem;
  }
  .note {
    position: relative;
    border-bottom: 2px solid transparent;
    cursor: default;
  }
  .note.missed {
    border-bottom-color: var(--bad);
  }
  .note.waiting {
    color: var(--ink-3);
  }
  .misses {
    display: inline-flex;
    gap: 0.25rem;
    margin-right: 0.2rem;
    font-size: 0.75em;
    color: var(--bad-ink);
  }
  .misses .out {
    text-decoration: line-through;
  }
  [data-tip]:hover::after {
    content: attr(data-tip);
    position: absolute;
    bottom: calc(100% + 6px);
    left: 50%;
    transform: translateX(-50%);
    background: var(--text-color);
    color: var(--bg-color);
    font-family: var(--font);
    font-size: 0.8rem;
    font-weight: 400;
    padding: 0.3rem 0.55rem;
    border-radius: 6px;
    white-space: nowrap;
    pointer-events: none;
    z-index: 2;
  }
  .actions {
    display: flex;
    justify-content: center;
  }
  button.icon {
    position: relative;
    display: inline-flex;
    padding: 0.4rem 0.7rem;
    background: transparent;
    border-color: transparent;
    color: var(--ink-3);
  }
  button.icon:hover,
  button.icon[aria-pressed='true'] {
    color: var(--ink);
  }
  button.icon[data-tip]:hover::after {
    bottom: auto;
    top: calc(100% + 6px);
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  @media (max-width: 720px) {
    .top {
      grid-template-columns: 1fr;
    }
    .big {
      flex-direction: row;
      gap: 2rem;
    }
  }
</style>
