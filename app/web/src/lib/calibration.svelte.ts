// A calibration as it runs: takes the user through what to play while recording it,
// then has calibrate.ts choose the settings. components/Calibrate.svelte shows it.

import { INSTRUMENTS } from '../../../shared/instruments';
import {
  applyParams,
  audio,
  effectiveParams,
  endCalibrating,
  instrumentDefaults,
  setCalibratingParams,
  startAudio,
  startCalibrating,
  stopRecording,
} from './audio/engine.svelte';
import { ai } from '../../../shared/ai';
import { loadDsp, type DetectorParams } from './audio/params';
import { ReplayPool } from './audio/replayPool';
import { scope, SCOPE_CAP } from './audio/scope';
import type { DetectorEvent } from './audio/types';
import { calibrate, holds, join, noiseLevel, octaveOff, sensitive, type Calibrated, type Chunk, type Played, type Span } from './calibrate';
import { currentInput, instrument, setParams, type InputSelection } from './settings.svelte';

/** What to play, in order. */
export const STEPS = ['silence', 'normal', 'soft', 'hand'] as const;
export type Step = (typeof STEPS)[number];

export const cal = $state({
  phase: 'silence' as Step | 'working' | 'done' | 'error',
  /** The step is up next: it begins when the user starts it. */
  waiting: true,
  /** How far along the step (or the work after) is, 0 to 1. */
  progress: 0,
  /** Each open string from the lowest: heard, skipped, or still to come. */
  strings: [] as ('heard' | 'skipped' | null)[],
  /** The last note heard, while strings are picked. */
  note: null as number | null,
  error: '',
  result: null as (Calibrated & { from: DetectorParams }) | null,
});

/** Time from Start to having the hands where they should be, ms. */
const LEAD = 1500;
const SILENCE = 3000;
const HAND = 5000;
/** How long the last string rings before moving on, ms. */
const TAIL = 1000;
/** Shortest time between two strings, ms: sooner is the same pick. */
const BETWEEN = 250;
/** Recorded ahead of each step but left out of it, s. */
const BEFORE = 0.5;

class Stopped extends Error {}
/** Goes up when a calibration starts or is closed, which ends the one before. */
let run = 0;
let pool: ReplayPool | null = null;
/** What the calibration in progress is for. */
let target: { sel: InputSelection | null; defaults: DetectorParams } | null = null;
let onNote: (e: DetectorEvent) => void = () => {};

/** Newest frame of the input, as the detector counts them. */
const nowFrame = () => scope.end * scope.hopFrames;
const strings = () => INSTRUMENTS[instrument()].tuning;

/** Wait for `done`, as long as this calibration goes on and audio runs. */
async function until(id: number, done: () => boolean) {
  for (;;) {
    if (id !== run) throw new Stopped();
    if (audio.status !== 'running') throw new Error(audio.error || ai('Audio stopped.'));
    if (done()) return;
    await new Promise((r) => setTimeout(r, 30));
  }
}

async function wait(id: number, ms: number, showProgress = false) {
  const t0 = performance.now();
  await until(id, () => {
    const t = (performance.now() - t0) / ms;
    if (showProgress) cal.progress = Math.min(1, t);
    return t >= 1;
  });
}

/** Show the step, and wait for the user to start it. */
async function next(id: number, step: Step) {
  Object.assign(cal, { phase: step, waiting: true, progress: 0, note: null });
  cal.strings = strings().map(() => null);
  await until(id, () => !cal.waiting);
}

/** The Start button: of the first step, which begins a calibration, or of one waiting. */
export function startStep() {
  if (cal.phase === 'silence') void startCalibration();
  else cal.waiting = false;
}

/** Record for `ms`. */
async function timed(id: number, ms: number): Promise<Span> {
  await wait(id, LEAD);
  const from = nowFrame();
  await wait(id, ms, true);
  return [from, nowFrame()];
}

/** Record each open string being picked, from the lowest. */
async function played(id: number): Promise<Played> {
  const tuning = strings();
  const from = nowFrame();
  const picks: Played['picks'] = [];
  const gap = (BETWEEN / 1000) * audio.info!.sampleRate;
  onNote = (e) => {
    cal.note = e.midi;
    const i = cal.strings.indexOf(null);
    if (i < 0 || octaveOff(e.midi, tuning[i]) === null) return;
    if (picks.length && e.onsetFrame < picks[picks.length - 1].frame + gap) return;
    picks.push({ frame: e.onsetFrame, midi: tuning[i] });
    cal.strings[i] = 'heard';
  };
  await until(id, () => !cal.strings.includes(null));
  onNote = () => {};
  await wait(id, TAIL);
  return { span: [from, nowFrame()], picks, skipped: tuning.filter((_, i) => cal.strings[i] === 'skipped') };
}

/** Give up on the string to pick now. */
export function skipString() {
  const i = cal.strings.indexOf(null);
  if (i >= 0) cal.strings[i] = 'skipped';
}

async function startCalibration() {
  closeCalibration();
  const id = run;
  cal.waiting = false;
  try {
    if (audio.status !== 'running') await startAudio();
    if (id !== run) return;
    if (audio.status !== 'running') throw new Error(audio.error);
    target = { sel: currentInput(), defaults: await instrumentDefaults() };
    if (id !== run) return;

    const sampleRate = audio.info!.sampleRate;
    const before = BEFORE * sampleRate;
    let chunks: Chunk[] = [];
    const spans: Span[] = [];
    startCalibrating(
      (e) => e.kind === 'note' && onNote(e),
      (samples, first) => {
        chunks.push({ first, samples });
        // However long the user takes to start a step, only its last moment is kept.
        if (cal.waiting) chunks = chunks.filter((c) => holds(c, [...spans, [first, Infinity]], before));
      },
    );
    const silence = await timed(id, SILENCE);
    spans.push(silence);
    const quiet: number[] = [];
    for (let i = Math.max(0, scope.end - SCOPE_CAP, silence[0] / scope.hopFrames); i < scope.end; i++) quiet.push(scope.level[i % SCOPE_CAP]);
    await setCalibratingParams(sensitive(noiseLevel(quiet)));

    await next(id, 'normal');
    const normal = await played(id);
    spans.push(normal.span);
    await next(id, 'soft');
    const soft = await played(id);
    spans.push(soft.span);
    if (!normal.picks.length && !soft.picks.length) throw new Error(ai('No notes heard.'));
    await next(id, 'hand');
    const hand = await timed(id, HAND);
    spans.push(hand);

    cal.phase = 'working';
    cal.progress = 0;
    await stopRecording();
    if (id !== run) return;
    await endCalibrating(); // the user's own settings again
    const { samples, at } = join(chunks, spans, before);
    const span = ([a, b]: Span): Span => [at(a), at(b)];
    const take = (p: Played): Played => ({ ...p, span: span(p.span), picks: p.picks.map((x) => ({ ...x, frame: at(x.frame) })) });
    const from = { ...(await effectiveParams(target.sel)), tunerMode: 0 };
    const { bytes } = await loadDsp();
    if (id !== run) return;
    const workers = (pool = new ReplayPool({ wasm: bytes, samples, sampleRate }));
    const result = await calibrate(
      { sampleRate, silence: span(silence), normal: take(normal), soft: take(soft), hand: span(hand) },
      from,
      target.defaults,
      (p) => workers.run(p),
      (done) => {
        if (id === run) cal.progress = done;
      },
    );
    if (id !== run) return;
    workers.close();
    cal.result = { ...result, from };
    cal.phase = 'done';
  } catch (e) {
    if (id !== run || e instanceof Stopped) return;
    closeCalibration();
    cal.error = (e as Error).message;
    cal.phase = 'error';
  }
}

export async function applyCalibration() {
  if (cal.result && target) setParams(target.sel, cal.result.changes, target.defaults);
  closeCalibration();
  await applyParams();
}

/** End it, wherever it is, and go back to the first step. Nothing is saved. */
export function closeCalibration() {
  run++;
  pool?.close();
  pool = null;
  onNote = () => {};
  void endCalibrating();
  Object.assign(cal, { phase: 'silence', waiting: true, progress: 0, strings: [], note: null, error: '', result: null });
}
