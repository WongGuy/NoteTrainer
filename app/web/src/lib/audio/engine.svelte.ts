// The active audio input and its live state, shared by all pages.

import { BrowserInput } from './browser';
import { HelperInput } from './helper';
import { holdOutput, releaseOutput } from './output';
import { loadDsp, type DetectorParams } from './params';
import type { AskedWays, AudioInput, DetectorEvent, InputInfo } from './types';
import { addScopeChunk, addScopeEvent, resetScope } from './scope';
import { currentInput, inputKey, instrument, local, synced, type InputSelection } from '../settings.svelte';
import { INSTRUMENTS, type InstrumentId } from '../../../../shared/instruments';
import { capLog } from '../debug/capture';

export const audio = $state({
  status: 'off' as 'off' | 'starting' | 'running' | 'error',
  error: '',
  /** Starting is taking long enough for the header to say so (see SLOW_START_MS). */
  slowStart: false,
  info: null as InputInfo | null,
  levelDb: -120,
  /** Noise gate the running detector uses, dBFS. */
  gateDb: null as number | null,
  peak: 0,
  dropouts: 0,
  /** Most recent pitched note, for the live readout. */
  lastNote: null as DetectorEvent | null,
  /** Detector delays (pick to decision) of recent notes, ms. */
  recentDetectMs: [] as number[],
  /** Event delivery delay (decision to page), recent notes, ms. */
  recentDeliveryMs: [] as number[],
  /** Latest tuner reading. */
  pitch: null as DetectorEvent | null,
  /** The tuner is open: what is played is for it, not for the drills. */
  tunerMode: false,
  /** Calibrating: what is played is for that, not for the drills. */
  calibrating: false,
  /** The user let go of the device; don't start it again until they ask. */
  released: false,
});

/** Most starts are quicker than this; the header's one label changing for those would only flicker. */
const SLOW_START_MS = 300;

let current: AudioInput | null = null;
/** The input `current` was started on. */
let currentSel: InputSelection | null = null;
let defaults: DetectorParams | null = null;
const listeners = new Set<(e: DetectorEvent) => void>();
/** When the tuner or calibration last closed: notes picked before then were for it. */
let drillsFromMs = -Infinity;
/** Calibration, while it runs: it takes the notes, and changes some detection settings. */
let calibrator: { onEvent: (e: DetectorEvent) => void; params: Partial<DetectorParams> } | null = null;

/** The chords drill's page is open: strings are left to ring under the ones picked after them. */
let ringing = false;
/** The chord it asks for, as MIDI notes: a strum is compared with it. */
let chord: readonly number[] = [];
/** Or every way to play it, where any will do. The list before is kept too: a strum may have been heard by that one still. */
let ways: AskedWays = { id: 0, list: [] };
let waysBefore = ways;
/** For a helper from before it could listen that way: a picked note still reads as one through strings ringing under it with the pitch reading no stricter than this. */
const RINGING_YIN = 0.15;

function ringingParams(own: DetectorParams): Partial<DetectorParams> {
  const [chord1 = 0, chord2 = 0, chord3 = 0, chord4 = 0, chord5 = 0, chord6 = 0] = chord;
  return { ringing: 1, chord1, chord2, chord3, chord4, chord5, chord6, yinThreshold: Math.max(own.yinThreshold, RINGING_YIN) };
}

/** What a strum is compared with now. */
const waysNow = (): AskedWays => (ringing && !audio.tunerMode && !calibrator ? ways : { id: 0, list: [] });

/** The drills can hear what is played: audio is running, and neither the tuner nor calibration is open. */
export const drillsHear = () => audio.status === 'running' && !audio.tunerMode && !audio.calibrating;

/** Subscribe to what is played for the drills (nothing while tuning). Returns an unsubscribe function. */
export function onDetector(fn: (e: DetectorEvent) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export async function defaultParams(): Promise<DetectorParams> {
  defaults ??= (await loadDsp()).defaults;
  return defaults;
}

/** The detector's defaults with the instrument's own on top (a bass reaches lower). */
export async function instrumentDefaults(inst: InstrumentId = instrument()): Promise<DetectorParams> {
  return { ...(await defaultParams()), ...INSTRUMENTS[inst].params };
}

/** The instrument's defaults, then this device's overrides, then account A4 and the tuner switch. */
export async function effectiveParams(sel: InputSelection | null = currentInput()): Promise<DetectorParams> {
  const own = { ...(await instrumentDefaults()), ...(local.params[inputKey(sel)] ?? {}) };
  return {
    ...own,
    ...(ringing && !audio.tunerMode && ringingParams(own)),
    a4Hz: synced.settings.a4Hz,
    tunerMode: audio.tunerMode ? 1 : 0,
    ...calibrator?.params,
  };
}

function push(list: number[], v: number) {
  list.push(v);
  if (list.length > 20) list.shift();
}

export async function startAudio(sel: InputSelection | null = currentInput()) {
  stopAudio();
  audio.released = false;
  if (!sel) {
    audio.status = 'error';
    audio.error = 'Choose an input in Settings first.';
    return;
  }
  audio.status = 'starting';
  audio.error = '';
  const input: AudioInput =
    sel.kind === 'browser'
      ? new BrowserInput(sel.deviceId, sel.label, sel.channel)
      : new HelperInput(local.helperPort, sel.device, sel.channel, sel.bufferSize);
  current = input;
  currentSel = sel;
  setTimeout(() => {
    if (current === input && audio.status === 'starting') audio.slowStart = true;
  }, SLOW_START_MS);
  resetScope();
  input.onScope = addScopeChunk;
  input.onEvent = (e) => {
    addScopeEvent(e);
    if (e.kind === 'chord' && e.freqHz) e.notes = [ways, waysBefore].find((w) => w.id === e.freqHz)?.list[e.midi];
    if (e.kind !== 'pitch') capLog('det', { ...e });
    if (e.kind === 'note') {
      audio.lastNote = e;
      push(audio.recentDetectMs, e.detectMs);
      push(audio.recentDeliveryMs, e.receivedMs - e.emitMs);
    } else if (e.kind === 'pitch' && audio.tunerMode) {
      audio.pitch = e;
    }
    if (calibrator) return calibrator.onEvent(e);
    if (audio.tunerMode || e.pluckMs < drillsFromMs) return;
    listeners.forEach((fn) => fn(e));
  };
  input.onMeter = (m) => {
    audio.levelDb = m.levelDb;
    audio.peak = m.peak;
    audio.dropouts = m.dropouts;
  };
  input.onError = (message) => {
    if (current !== input) return;
    audio.status = 'error';
    audio.error = message;
    stopAudio(false);
  };
  try {
    await holdOutput(); // before the input opens
    if (current !== input) return;
    const params = await effectiveParams(sel);
    const info = await input.start(params, waysNow());
    capLog('input-start', { sel, info, params });
    if (current !== input) return input.stop();
    audio.gateDb = params.gateDb;
    audio.info = info;
    audio.status = 'running';
    audio.slowStart = false;
  } catch (e) {
    if (current !== input) return;
    input.stop();
    releaseOutput();
    current = null;
    audio.slowStart = false;
    audio.status = 'error';
    audio.error = explain(e);
  }
}

function explain(e: unknown): string {
  const err = e as Error & { name?: string };
  if (err?.name === 'NotAllowedError') return 'Microphone permission was denied.';
  if (err?.name === 'NotFoundError' || err?.name === 'OverconstrainedError') return 'That input device is not available. Pick another in Settings.';
  return err?.message || String(e);
}

export function stopAudio(resetStatus = true) {
  audio.slowStart = false;
  current?.stop();
  releaseOutput();
  current = null;
  currentSel = null;
  audio.info = null;
  audio.levelDb = -120;
  audio.peak = 0;
  if (resetStatus) {
    audio.status = 'off';
    audio.error = '';
  }
}

/** Stop and free the input device (mic or ASIO helper) so other apps can use it.
 *  Audio stays off until something calls startAudio explicitly. */
export function releaseAudio() {
  stopAudio();
  audio.released = true;
}

/** Push changed settings to the running detector. */
export async function applyParams() {
  if (current) {
    const params = await effectiveParams();
    const asked = waysNow();
    capLog('params', { params, ways: asked });
    current.setParams(params, asked);
    audio.gateDb = params.gateDb;
  }
}

/** Hear notes through others ringing on, or go back to the settings as they are. */
export async function setRinging(on: boolean) {
  ringing = on;
  await applyParams();
}

/** While ringing: the notes a strum should have. None: nothing is asked. */
export async function askChord(notes: readonly number[]) {
  if (notes.join() === chord.join()) return;
  chord = notes;
  if (ringing) await applyParams();
}

/** While ringing: every way to play the chord asked for, any of which a strum may be. None: nothing is asked. */
export async function askWays(list: AskedWays['list']) {
  if (!list.length && !ways.list.length) return;
  waysBefore = ways;
  ways = { id: (ways.id % 9999) + 1, list };
  if (ringing) await applyParams();
}

const sameInput = (a: InputSelection | null, b: InputSelection | null) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The instrument changed: keep listening, now on its input with its detection
 * settings. Same input: only the settings change. Its own input: start that one.
 * No input yet: audio goes off.
 */
export async function instrumentChanged() {
  const sel = currentInput();
  const wasOn = audio.status === 'running' || audio.status === 'starting' || audio.status === 'error';
  if (current && sameInput(sel, currentSel)) return applyParams();
  stopAudio();
  if (wasOn && sel && !audio.released) await startAudio(sel);
}

/** Open or close the tuner. Open, it takes the drills' notes and pauses them (see drillsHear). */
export async function setTunerMode(on: boolean) {
  if (on === audio.tunerMode) return;
  audio.tunerMode = on;
  audio.pitch = null;
  if (!on) drillsFromMs = performance.now();
  await applyParams();
}

/** Calibration needs the raw input, which the ASIO helper doesn't send. */
export const canCalibrate = (sel: InputSelection | null) => sel?.kind === 'browser';

/** Hand the input over to calibration: notes to `onEvent`, raw audio to `onAudio`. */
export function startCalibrating(onEvent: (e: DetectorEvent) => void, onAudio: (samples: Float32Array, first: number) => void) {
  calibrator = { onEvent, params: {} };
  audio.calibrating = true;
  current?.startRecording?.(onAudio);
}

/** Detection settings to use while calibrating, on top of the user's own. */
export async function setCalibratingParams(params: Partial<DetectorParams>) {
  if (!calibrator) return;
  calibrator.params = params;
  await applyParams();
}

/** The recording is complete once this resolves. */
export const stopRecording = () => current?.stopRecording?.() ?? Promise.resolve();

/** Give the input back, with the user's own settings. */
export async function endCalibrating() {
  if (!calibrator) return;
  calibrator = null;
  audio.calibrating = false;
  drillsFromMs = performance.now();
  void stopRecording();
  await applyParams();
}

/** Fake helper device only. */
export function fakePluck(midi: number, amp = 0.3, voice = 0) {
  if (current instanceof HelperInput) current.fakePluck(midi, amp, voice);
}
