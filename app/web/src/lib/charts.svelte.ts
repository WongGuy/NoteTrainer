// The Chart page's drill: the chord tones of a song's changes, chord
// by chord in the order they are played, over and over at the player's own speed.
// Charts and the choices made here stay on this computer.

import { ai } from '../../../shared/ai';
import { DrillEngine, shuffle, type QueueItem } from './drill';
import { DrillSession } from './session.svelte';
import { audio } from './audio/engine.svelte';
import { GRACE_MS, noteGoal, roundMs } from './fretboard.svelte';
import { instrument } from './settings.svelte';
import { queueAttempt, queueSegment } from './sync';
import { CHORD_PARTS, chartSteps, refill, sections, trimmed, type Bar, type BarRange, type Chart, type ChartStep, type ChordPart } from '../../../shared/chart';
import { summarizeRound, type RoundEvent, type RoundSummary } from '../../../shared/fretboard';
import { readIReal, type ImportedChart } from '../../../shared/ireal';
import { ROOTS, drillRoot } from '../../../shared/theory';
import { isOpenEnded, roundLimit, type DrillConfig, type RoundChoice, type RoundLimit, type ToneOrder } from '../../../shared/types';

export interface ChartConfig extends RoundChoice {
  /** The chart in use, by id. */
  chart: string | null;
  /** The parts of each chord asked, in CHORD_PARTS order. */
  parts: ChordPart[];
  order: ToneOrder;
  /** The bars to practice; null for all of them. */
  range: BarRange | null;
}

/** How a written chord went in a session. */
export interface ChordMark {
  /** Mean time per right note; null when none was timed. */
  ms: number | null;
  misses: number;
}

/** A chord's place in its chart, as a key. */
export const markKey = (at: { bar: number; index: number }) => `${at.bar}.${at.index}`;

export type ChartResult = RoundSummary & {
  limit: RoundLimit;
  early: boolean;
  activeMs: number;
  /** The chart played, by id. */
  chartId: string;
  title: string;
  /** The bars played: a section's name, or "5-8"; null for all of them. */
  part: string | null;
  parts: ChordPart[];
  /** By markKey. */
  marks: Record<string, ChordMark>;
};

function load<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}

export const charts = $state({
  list: load<Chart[]>('nt.charts', []),
  config: { chart: null, range: null, parts: ['1', '3', '5', '7'], order: 'ascending', goal: 'loops', ...load<Partial<ChartConfig>>('nt.chartDrill', {}) } as ChartConfig,
  /** The chart being written or changed, kept while other pages are open. `saved`: it as last saved. */
  draft: null as { chart: Chart; saved: string } | null,
  phase: 'idle' as 'idle' | 'running' | 'done',
  limit: { goal: 'time', length: 1 } as RoundLimit,
  /** Right notes that end the session; null when time or nothing does. */
  goal: null as number | null,
  right: 0,
  msLeft: 60_000,
  msPlayed: 0,
  summary: null as ChartResult | null,
});

const save = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));

export function setChart(patch: Partial<ChartConfig>) {
  // The bars picked are one chart's.
  const other = patch.chart !== undefined && patch.chart !== currentChart()?.id;
  charts.config = { ...charts.config, ...(other && { range: null }), ...patch };
  save('nt.chartDrill', charts.config);
}

/** The chart in use: the one picked, or the first. */
export const currentChart = (): Chart | undefined => charts.list.find((c) => c.id === charts.config.chart) ?? charts.list[0];

/** What the next session asks. */
export const steps = (): ChartStep[] => {
  const chart = currentChart();
  return chart ? chartSteps(chart.bars, charts.config.parts, charts.config.range) : [];
};

/** Keep this list of charts. Returns what went wrong, if anything. */
function store(list: Chart[]): string | undefined {
  const sorted = [...list].sort((a, b) => a.title.localeCompare(b.title));
  try {
    save('nt.charts', sorted);
  } catch {
    return ai('Not enough browser storage.'); // the browser's limit, about 5 MB
  }
  charts.list = sorted;
}

const sameAs = (a: ImportedChart) => (b: Chart) => a.title === b.title && JSON.stringify(a.bars) === JSON.stringify(b.bars);

/** Add the charts in some pasted text, and use the first of them. Returns what went wrong, if anything. */
export function importCharts(text: string): string | undefined {
  const found = readIReal(text);
  if (!found.length) return ai('No iReal Pro chart found.');
  let first: string | undefined;
  const added: Chart[] = [];
  for (const c of found) {
    // One already here is only picked, not added twice.
    const have = [...charts.list, ...added].find(sameAs(c));
    if (!have) added.push({ ...c, id: crypto.randomUUID() });
    first ??= (have ?? added[added.length - 1]).id;
  }
  const error = store([...charts.list, ...added]);
  if (!error) setChart({ chart: first });
  return error;
}

export function deleteChart(id: string) {
  store(charts.list.filter((c) => c.id !== id));
  setChart({ chart: charts.list[0]?.id ?? null, range: null });
}

/** Open the editor on a chart, or on eight blank bars. */
export function editChart(chart?: Chart) {
  const copy: Chart = chart
    ? ($state.snapshot(chart) as Chart)
    : { id: crypto.randomUUID(), title: '', composer: '', key: '', bars: Array.from({ length: 8 }, (_, i): Bar => ({ chords: [], ...(i === 0 && { section: 'A' }) })) };
  charts.draft = { chart: copy, saved: JSON.stringify(copy) };
}

export const draftChanged = () => charts.draft != null && JSON.stringify(charts.draft.chart) !== charts.draft.saved;

export function closeDraft() {
  charts.draft = null;
}

/** Keep the draft and practice it. Returns what went wrong, if anything. */
export function saveDraft(): string | undefined {
  const c = $state.snapshot(charts.draft!.chart) as Chart;
  const chart: Chart = { ...c, title: c.title.trim() || ai('Untitled'), composer: c.composer.trim(), bars: trimmed(refill(c.bars)) };
  const error = store([...charts.list.filter((x) => x.id !== chart.id), chart]);
  if (error) return error;
  toIdle(); // results were for the chart as it was
  setChart({ chart: chart.id, range: null });
  closeDraft();
}

/** The session's chart and steps, fixed when it starts, and the next step to queue. */
let chart: Chart | undefined;
let playing: ChartStep[] = [];
let next = 0;
let events: RoundEvent[] = [];
/** Each written chord's right-note times and misses this session. */
let tally = new Map<string, { times: number[]; misses: number }>();
/** The chord a right note was for: the queue has moved on by the time it is counted. */
let asked = '';

const drillFor = (): DrillConfig => ({
  roots: ROOTS.filter((r) => playing.some((s) => drillRoot(chart!.bars[s.bar].chords[s.chord].root) === r)),
  intervals: [...new Set(playing.flatMap((s) => s.tones))],
  order: charts.config.order,
});

function drawItem(): Omit<QueueItem, 'id'> | null {
  const step = playing[next++ % playing.length];
  if (!step) return null;
  const { root, quality, bass } = chart!.bars[step.bar].chords[step.chord];
  const tones = [...step.tones];
  if (charts.config.order === 'descending') tones.reverse();
  else if (charts.config.order === 'random') shuffle(tones, Math.random);
  return { root, tones, chord: { quality, bass, bar: step.bar, index: step.chord } };
}

export const session = new DrillSession(
  () =>
    new DrillEngine(drillFor(), {
      source: audio.info?.kind ?? 'browser',
      mode: 'charts',
      instrument: instrument(),
      drawItem,
      // Any octave. A chart can name roots the drills don't (Cb): saved under the one they do.
      judge: (midi, { root, pc }) => {
        asked = markKey(session.engine.queue[0].chord!);
        return midi % 12 === pc ? { root: drillRoot(root) } : null;
      },
      onAttempt: queueAttempt,
      onSegment: queueSegment,
    }),
  {
    accepts: (ev) => {
      if (charts.phase !== 'running') return false;
      const limit = roundMs(charts.limit);
      if (limit != null && session.engine.activeMs(ev.pluckMs) > limit) {
        endRound(false);
        return false;
      }
      return true;
    },
    onOutcome: (out, ev) => {
      const t = session.engine.activeMs(ev.pluckMs);
      const mark = tally.get(asked) ?? { times: [], misses: 0 };
      tally.set(asked, mark);
      if (out.kind === 'correct') {
        const a = out.attempt;
        events.push({ t, name: a.interval, midi: a.midi ?? 0, ok: true, ms: a.responseMs, interrupted: a.interrupted });
        if (!a.interrupted) mark.times.push(a.responseMs);
        charts.right++;
        if (charts.goal != null && charts.right >= charts.goal) endRound(false);
      } else if (out.kind === 'wrong') {
        mark.misses++;
        events.push({ t, name: out.target.interval, midi: out.midi, ok: false, outside: false });
      }
    },
  },
);

/** Start a session, from the top of the chart, or resume one cut short by lost audio. */
export function startOrResume() {
  if (charts.phase === 'running') {
    if (session.view.paused) session.togglePause();
    return;
  }
  const todo = steps();
  if (!todo.length) return;
  chart = $state.snapshot(currentChart()) as Chart;
  playing = todo;
  next = 0;
  events = [];
  tally = new Map();
  charts.limit = roundLimit(charts.config);
  charts.goal = charts.limit.goal === 'loops' ? charts.limit.length * todo.reduce((n, s) => n + s.tones.length, 0) : noteGoal(charts.limit);
  charts.right = 0;
  session.engine.setInstrument(instrument());
  next = 0; // the engine may just have been made, which draws a queue of its own
  session.engine.setConfig(drillFor(), performance.now());
  session.resetSession();
  session.start();
  charts.phase = 'running';
  charts.msLeft = roundMs(charts.limit) ?? 0;
  charts.msPlayed = 0;
}

/** End the session now (from the pause screen) and show its results. */
export function endSession() {
  endRound(true);
}

function endRound(early: boolean) {
  if (charts.phase !== 'running') return;
  session.suspend();
  if (charts.right === 0) return toIdle(); // no right notes: no results
  const limit = roundMs(charts.limit);
  const played = session.engine.activeMs(performance.now());
  charts.phase = 'done';
  charts.msLeft = 0;
  charts.msPlayed = limit == null ? played : Math.min(played, limit);
  charts.summary = {
    ...summarizeRound(events, charts.msPlayed),
    limit: charts.limit,
    early: early || isOpenEnded(charts.limit),
    activeMs: charts.msPlayed,
    chartId: chart!.id,
    title: chart!.title,
    part: partName(chart!.bars, charts.config.range),
    marks: Object.fromEntries(
      [...tally].map(([key, { times, misses }]) => [key, { ms: times.length ? times.reduce((a, b) => a + b) / times.length : null, misses }]),
    ),
    parts: CHORD_PARTS.filter((p) => charts.config.parts.includes(p)),
  };
}

/** The bars picked, by section if they are one. */
export function partName(bars: readonly Bar[], range: BarRange | null): string | null {
  if (!range) return null;
  const [from, to] = range;
  const section = sections(bars).find((s) => s.range[0] === from && s.range[1] === to);
  return section?.name ?? (from === to ? `${from + 1}` : `${from + 1}-${to + 1}`);
}

function toIdle() {
  charts.phase = 'idle';
  charts.summary = null;
  charts.msLeft = 0;
  charts.msPlayed = 0;
  session.resetSession();
}

setInterval(() => {
  if (charts.phase !== 'running' || !session.hasEngine) return;
  const used = session.engine.activeMs(performance.now());
  charts.msPlayed = used;
  const limit = roundMs(charts.limit);
  if (limit == null) return;
  charts.msLeft = Math.max(0, limit - used);
  if (used >= limit + GRACE_MS) endRound(false);
}, 100);

/** Signed in or out, or the instrument changed: a session belongs to the ones it was played with. */
export function chartsReset() {
  if (!session.hasEngine) return;
  session.suspend();
  session.engine.newSegment();
  toIdle();
}
