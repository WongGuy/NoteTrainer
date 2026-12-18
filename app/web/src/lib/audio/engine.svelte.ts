// The active audio input and its live state, shared by all pages.

import { BrowserInput } from './browser';
import { HelperInput } from './helper';
import { loadDsp, type DetectorParams } from './params';
import type { AudioInput, DetectorEvent, InputInfo } from './types';
import { addScopeChunk, addScopeEvent, resetScope } from './scope';
import { currentInput, inputKey, instrument, local, synced, type InputSelection } from '../settings.svelte';
import { INSTRUMENTS, type InstrumentId } from '../../../../shared/instruments';
import { capLog } from '../debug/capture';
import { ai } from '../../../../shared/ai';

export const audio = $state({
  status: 'off' as 'off' | 'starting' | 'running' | 'error',
  error: '',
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
  tunerMode: false,
  /** The user let go of the device; don't start it again until they ask. */
  released: false,
});

let current: AudioInput | null = null;
/** The input `current` was started on. */
let currentSel: InputSelection | null = null;
let defaults: DetectorParams | null = null;
const listeners = new Set<(e: DetectorEvent) => void>();

/** Subscribe to detector events. Returns an unsubscribe function. */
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
  const base = await instrumentDefaults();
  return {
    ...base,
    ...(local.params[inputKey(sel)] ?? {}),
    a4Hz: synced.settings.a4Hz,
    tunerMode: audio.tunerMode ? 1 : 0,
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
    audio.error = ai('Choose an input in Settings first.');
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
  resetScope();
  input.onScope = addScopeChunk;
  input.onEvent = (e) => {
    addScopeEvent(e);
    if (e.kind !== 'pitch') capLog('det', { ...e });
    if (e.kind === 'note') {
      audio.lastNote = e;
      push(audio.recentDetectMs, e.detectMs);
      push(audio.recentDeliveryMs, e.receivedMs - e.emitMs);
    } else if (e.kind === 'pitch') {
      audio.pitch = e;
    }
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
    const params = await effectiveParams(sel);
    const info = await input.start(params);
    capLog('input-start', { sel, info, params });
    if (current !== input) return input.stop();
    audio.gateDb = params.gateDb;
    audio.info = info;
    audio.status = 'running';
  } catch (e) {
    if (current !== input) return;
    input.stop();
    current = null;
    audio.status = 'error';
    audio.error = explain(e);
  }
}

function explain(e: unknown): string {
  const err = e as Error & { name?: string };
  if (err?.name === 'NotAllowedError') return ai('Microphone permission was denied. Allow it in the address bar, then try again.');
  if (err?.name === 'NotFoundError' || err?.name === 'OverconstrainedError') return ai('That input device is not available. Pick another in Settings.');
  return err?.message || String(e);
}

export function stopAudio(resetStatus = true) {
  current?.stop();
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
    capLog('params', { params });
    current.setParams(params);
    audio.gateDb = params.gateDb;
  }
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

export async function setTunerMode(on: boolean) {
  audio.tunerMode = on;
  if (!on) audio.pitch = null;
  await applyParams();
}

/** Fake helper device only. */
export function fakePluck(midi: number, amp = 0.3, voice = 0) {
  if (current instanceof HelperInput) current.fakePluck(midi, amp, voice);
}
