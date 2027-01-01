// The Chart page's drill: the chord tones of a song's changes, or whole chords in any
// shape, chord by chord in the order they are played, over and over at the player's own speed.
// Charts and the choices made here stay on this computer.

import { ai } from '../../../shared/ai';
import { DrillEngine, itemName, shuffle, type NoteOutcome, type QueueItem } from './drill';
import type { DetectorEvent } from './audio/types';
import { DrillSession } from './session.svelte';
import { audio } from './audio/engine.svelte';
import { GRACE_MS, noteGoal, roundMs } from './fretboard.svelte';
import { instrument } from './settings.svelte';
import { queueAttempt, queueSegment } from './sync';
import { CHORD_PARTS, chartSteps, chordTones, inPlayedKey, refill, sections, trimmed, type Bar, type BarRange, type Chart, type ChartStep, type ChordPart } from '../../../shared/chart';
import { SRS } from '../../../shared/chordSrs';
import { playable, waysToPlay } from '../../../shared/chordWays';
import { summarizeRound, type HistoryNote, type RoundEvent, type RoundSummary } from '../../../shared/fretboard';
import { readIReal, type ImportedChart } from '../../../shared/ireal';
import { INSTRUMENTS } from '../../../shared/instruments';
import { ROOTS, drillRoot, interval, mod12, pitchClass } from '../../../shared/theory';
import { isOpenEnded, roundLimit, type DrillConfig, type RoundChoice, type RoundLimit, type ToneOrder } from '../../../shared/types';

/** What a chart asks of each chord: its tones one by one, or the chord itself. */
export const CHART_ASKS = ['intervals', 'chords'] as const;
export type ChartAsk = (typeof CHART_ASKS)[number];

export interface ChartConfig extends RoundChoice {
  ask: ChartAsk;
  /** The chart in use, by id. */
  chart: string | null;
  /** The playlist charts are picked from; null for all charts. */
  playlist: string | null;
  /** The parts of each chord asked, in CHORD_PARTS order. */
  parts: ChordPart[];
  order: ToneOrder;
  /** The bars to practice; null for all of them. */
  range: BarRange | null;
  /** The bars were set by hand, even if they are a section's. Means nothing without a range. */
  custom: boolean;
}

/** How a written chord went in a session. */
export interface ChordMark {
  /** Mean time per right note, or per chord when those are asked; null when none was timed. */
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
  ask: ChartAsk;
  parts: ChordPart[];
  /** Chords asked: each kind of chord played, with its time per note. */
  kinds: HistoryNote[];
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
  config: { ask: 'intervals', chart: null, playlist: null, range: null, custom: false, parts: ['1', '3', '5', '7'], order: 'ascending', goal: 'loops', ...load<Partial<ChartConfig>>('nt.chartDrill', {}) } as ChartConfig,
  /** The chart being written or changed, kept while other pages are open. `saved`: it as last saved. */
  draft: null as { chart: Chart; saved: string } | null,
  phase: 'idle' as 'idle' | 'running' | 'done',
  limit: { goal: 'time', length: 1 } as RoundLimit,
  /** Right notes (or chords, when those are asked) that end the session; null when time or nothing does. */
  goal: null as number | null,
  right: 0,
  msLeft: 60_000,
  msPlayed: 0,
  summary: null as ChartResult | null,
});

const save = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));

export function setChart(patch: Partial<ChartConfig>) {
  // The bars picked are one chart's.
  const other = patch.chart !== undefined && patch.chart !== writtenChart()?.id;
  charts.config = { ...charts.config, ...(other && { range: null }), ...patch };
  save('nt.chartDrill', charts.config);
}

const isIn = (c: Chart, playlist: string) => c.playlists?.includes(playlist) ?? false;

/** The playlist of starred charts. */
export const FAVORITES = 'Favorites';

export const isFavorite = (c: Chart) => isIn(c, FAVORITES);

/** Every playlist's name, Favorites first. */
export const playlists = (): string[] =>
  [...new Set(charts.list.flatMap((c) => c.playlists ?? []))].sort((a, b) => Number(b === FAVORITES) - Number(a === FAVORITES) || a.localeCompare(b));

/** The playlist picked, while any chart is in it. */
export const currentPlaylist = (): string | null => {
  const name = charts.config.playlist;
  return name != null && charts.list.some((c) => isIn(c, name)) ? name : null;
};

/** The charts to pick from: the playlist's, or all. */
export const listed = (): Chart[] => {
  const name = currentPlaylist();
  return name == null ? charts.list : charts.list.filter((c) => isIn(c, name));
};

/** The chart in use as it is written: the one picked, or the first. */
const writtenChart = (): Chart | undefined => charts.list.find((c) => c.id === charts.config.chart) ?? listed()[0];

/** The chart in use, in the key it is played in. */
export const currentChart = (): Chart | undefined => {
  const chart = writtenChart();
  return chart && inPlayedKey(chart);
};

/** The key the chart in use is written in. */
export const writtenKey = (): string => writtenChart()?.key ?? '';

/** Pick from one playlist (null: all charts). The chart in use stays if it is in it. */
export function setPlaylist(playlist: string | null) {
  const now = writtenChart();
  charts.config.playlist = playlist;
  const list = listed();
  setChart({ chart: (list.find((c) => c.id === now?.id) ?? list[0])?.id ?? null });
}

/** Use this chart, from all charts if it isn't in the playlist picked. */
function useChart(id: string) {
  const playlist = currentPlaylist();
  const inIt = playlist != null && charts.list.some((c) => c.id === id && isIn(c, playlist));
  setChart({ chart: id, playlist: inIt ? playlist : null });
}

/** What the next session asks for. Chord shapes are the guitar's only. */
export const chartAsk = (): ChartAsk => (instrument() === 'guitar' ? charts.config.ask : 'intervals');

/** What the next session asks. A chord is one answer: its root stands for it. */
export const steps = (): ChartStep[] => {
  const chart = currentChart();
  if (!chart) return [];
  if (chartAsk() === 'intervals') return chartSteps(chart.bars, charts.config.parts, charts.config.range);
  return chartSteps(chart.bars, CHORD_PARTS, charts.config.range)
    .filter((s) => playable(chart.bars[s.bar].chords[s.chord].quality))
    .map((s) => ({ ...s, tones: ['1'] }));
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

/** The same for charts with the same title and bars. */
const contents = (c: ImportedChart) => JSON.stringify([c.title, c.bars]);

/** Add the charts in some pasted text, and use the first of them. Returns what went wrong, if anything. */
export function importCharts(text: string): string | undefined {
  const found = readIReal(text);
  if (!found.length) return ai('No iReal Pro chart found.');
  const list = $state.snapshot(charts.list) as Chart[];
  const have = new Map(list.map((c) => [contents(c), c]));
  let first: Chart | undefined;
  for (const c of found) {
    // One already here is not added twice, only put in the playlist too.
    let chart = have.get(contents(c));
    if (!chart) {
      chart = { ...c, id: crypto.randomUUID() };
      have.set(contents(c), chart);
      list.push(chart);
    } else if (c.playlists) chart.playlists = [...new Set([...(chart.playlists ?? []), ...c.playlists])];
    first ??= chart;
  }
  const error = store(list);
  if (error) return error;
  if (found[0].playlists) charts.config.playlist = found[0].playlists[0];
  useChart(first!.id);
}

/** Change a chart; it stays the one in use. Returns what went wrong, if anything. */
function update(id: string, change: (c: Chart) => Partial<Chart>): string | undefined {
  setChart({ chart: id }); // also when it was only the first of the list
  return store(charts.list.map((c) => (c.id === id ? { ...c, ...change(c) } : c)));
}

/** Star a chart, or take its star off. Returns what went wrong, if anything. */
export const toggleFavorite = (id: string) =>
  update(id, (c) => {
    const others = (c.playlists ?? []).filter((p) => p !== FAVORITES);
    return { playlists: isFavorite(c) ? others : [...others, FAVORITES] };
  });

/** Move a chart to a key. Returns what went wrong, if anything. */
export const transposeChart = (id: string, key: string) => update(id, (c) => ({ playedIn: key === c.key ? undefined : key }));

export function deleteChart(id: string) {
  store(charts.list.filter((c) => c.id !== id));
  setChart({ chart: listed()[0]?.id ?? null, playlist: currentPlaylist(), range: null });
}

/** The charts that go with a playlist: those in no other one. */
export const onlyIn = (playlist: string): Chart[] => charts.list.filter((c) => isIn(c, playlist) && c.playlists!.length === 1);

/** Delete a playlist and its charts. Ones also in another playlist stay in that. */
export function deletePlaylist(playlist: string) {
  const gone = new Set(onlyIn(playlist).map((c) => c.id));
  const kept = charts.list.filter((c) => !gone.has(c.id));
  const before = writtenChart()?.id;
  store(kept.map((c) => (isIn(c, playlist) ? { ...c, playlists: c.playlists!.filter((p) => p !== playlist) } : c)));
  const now = writtenChart()?.id ?? null;
  setChart({ chart: now, playlist: null, ...(now !== before && { range: null }) });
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
  // The draft is in the key played. With its music as it was, so is the key it is written in; otherwise it is now written in this one.
  const music = (x: Chart) => JSON.stringify([x.key, x.bars]);
  const written = charts.list.find((x) => x.id === c.id);
  if (written && music(c) === music(JSON.parse(charts.draft!.saved))) Object.assign(chart, { key: written.key, bars: written.bars, playedIn: written.playedIn });
  const error = store([...charts.list.filter((x) => x.id !== chart.id), chart]);
  if (error) return error;
  toIdle(); // results were for the chart as it was
  useChart(chart.id);
  setChart({ range: null });
  closeDraft();
}

/** The session's chart and steps, fixed when it starts, and the next step to queue. */
let chart: Chart | undefined;
let playing: ChartStep[] = [];
let ask: ChartAsk = 'intervals';
let next = 0;
let events: RoundEvent[] = [];
/** Each written chord's right-note times and misses this session. */
let tally = new Map<string, { times: number[]; misses: number }>();
/** The chord a right note was for: the queue has moved on by the time it is counted. */
let asked = '';
/** Chords asked: the ones played, by name and by kind, and the current one with its wrong notes. */
let history: HistoryNote[] = [];
let kinds: HistoryNote[] = [];
let current: QueueItem | undefined;
let misses: number[] = [];

function nextUp() {
  current = session.engine.queue[0];
  asked = markKey(current.chord!);
}

const drillFor = (): DrillConfig => ({
  roots: ROOTS.filter((r) => playing.some((s) => drillRoot(chart!.bars[s.bar].chords[s.chord].root) === r)),
  intervals: [...new Set(playing.flatMap((s) => s.tones))],
  order: charts.config.order,
});

function drawItem(): Omit<QueueItem, 'id'> | null {
  const step = playing[next++ % playing.length];
  if (!step) return null;
  const { root, quality, bass } = chart!.bars[step.bar].chords[step.chord];
  if (ask === 'chords') return { root, tones: step.tones, chord: { quality, bass, bar: step.bar, index: step.chord }, ways: waysToPlay({ root, quality }, INSTRUMENTS.guitar.tuning) };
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
      help: { wrong: SRS.failWrong, ms: SRS.showMs },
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
    // A note of the chord that no shape has together with the ones before it.
    wrongNote: (midi, { root }): string | undefined => {
      const { chord, ways } = session.engine.queue[0];
      if (!ways) return;
      return chordTones(chord!.quality)!.some((x) => mod12(pitchClass(root) + interval(x.interval).semitones) === mod12(midi)) ? ai('no such shape') : undefined;
    },
    onOutcome: (out, ev) => {
      if (ask === 'chords') return onChord(out, ev);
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

function onChord(out: NoteOutcome, ev: DetectorEvent) {
  const t = session.engine.activeMs(ev.pluckMs);
  const mark = tally.get(asked) ?? { times: [], misses: 0 };
  tally.set(asked, mark);
  if (out.kind === 'wrong') {
    mark.misses++;
    misses.push(out.midi);
    events.push({ t, name: out.target.root, midi: out.midi, ok: false, outside: false });
    return;
  }
  if (out.kind === 'lead' || out.kind === 'ignored') return;
  const notes = out.kind === 'strum' ? out.notes : out.note ? [out.note] : [];
  for (const { midi, ms, interrupted, spelled } of notes) events.push({ t, name: spelled, midi, ok: true, ms, interrupted });
  if (out.kind === 'part') return;
  const { responseMs, interrupted, picks } = out.attempt;
  const entry = { done: true, interrupted, misses: misses.map((midi) => ({ midi, outside: false })) };
  history.push({ ...entry, name: itemName(current!), ms: responseMs });
  kinds.push({ ...entry, name: kindName(current!.chord!.quality), ms: responseMs / picks!.length });
  if (!interrupted) mark.times.push(responseMs);
  misses = [];
  charts.right++;
  nextUp();
  if (charts.goal != null && charts.right >= charts.goal) endRound(false);
}

/** A kind of chord on its own: a plain major one has no name without its root. */
const kindName = (quality: string) => quality || 'maj';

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
  ask = chartAsk();
  next = 0;
  events = [];
  history = [];
  kinds = [];
  misses = [];
  tally = new Map();
  charts.limit = roundLimit(charts.config);
  charts.goal = charts.limit.goal === 'loops' ? charts.limit.length * todo.reduce((n, s) => n + s.tones.length, 0) : noteGoal(charts.limit);
  charts.right = 0;
  session.engine.setInstrument(instrument());
  next = 0; // the engine may just have been made, which draws a queue of its own
  session.engine.setConfig(drillFor(), performance.now());
  session.resetSession();
  session.start();
  nextUp();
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
  if (charts.right === 0) return toIdle(); // nothing right: no results
  const limit = roundMs(charts.limit);
  const played = session.engine.activeMs(performance.now());
  if (misses.length) history.push({ name: itemName(current!), done: false, misses: misses.map((midi) => ({ midi, outside: false })) });
  charts.phase = 'done';
  charts.msLeft = 0;
  charts.msPlayed = limit == null ? played : Math.min(played, limit);
  charts.summary = {
    ...summarizeRound(events, charts.msPlayed),
    ...(ask === 'chords' && { history }),
    ask,
    kinds,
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

/** The bars picked, by section if they are one; null for all of them. */
export function partName(bars: readonly Bar[], range: BarRange | null): string | null {
  if (!range) return null;
  const [from, to] = range;
  const section = sections(bars).find((s) => s.range[0] === from && s.range[1] === to);
  if (!section && from === 0 && to === bars.length - 1) return null;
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
