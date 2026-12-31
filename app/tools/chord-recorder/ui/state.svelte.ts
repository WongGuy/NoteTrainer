// A recording session: the whole input goes to one WAV file while chords are asked for
// one after another, and session.json says which was asked for when.

import { ai } from '../../../shared/ai';
import { chordName } from '../../../shared/chordShapes';
import { INSTRUMENTS } from '../../../shared/instruments';
import { BrowserInput, listBrowserInputs, type BrowserDevice } from '../../../web/src/lib/audio/browser';
import { loadDsp } from '../../../web/src/lib/audio/params';
import type { DetectorEvent, ScopeChunk } from '../../../web/src/lib/audio/types';
import { Listener, makePlan, type Ask } from '../plan';
import type { Session, Take } from '../types';

export const { tuning } = INSTRUMENTS.guitar;
export const COUNTS = [20, 40, 80] as const;
const SILENCE_MS = 3000;
const KEY = 'nt.chordRecorder';

interface Saved {
  label: string;
  channel: number;
  count: number;
}
const saved: Saved = { label: '', channel: 0, count: 40, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };

export const rec = $state({
  phase: 'idle' as 'idle' | 'silence' | 'playing' | 'done',
  devices: [] as BrowserDevice[],
  deviceId: '',
  channel: saved.channel,
  count: saved.count,
  listening: false,
  levelDb: -120,
  clipped: false,
  plan: [] as Ask[],
  at: 0,
  /** Picks heard of the chord shown. */
  picks: 0,
  /** Chords saved. */
  kept: 0,
  folder: '',
  error: '',
});

let input: BrowserInput | null = null;
let sampleRate = 48000;
/** Levels since the input was started, one per `hop` device frames. */
let levels: number[] = [];
let hop = 1;
/** Device frame of the recording's first sample. */
let zero: number | null = null;
let session: Session | null = null;
let from = 0;
let listener: Listener | null = null;
/** Picks whose attack isn't over yet. */
let onsets: number[] = [];
let saving: Promise<void> = Promise.resolve();

const toMs = (frames: number) => (frames / sampleRate) * 1000;
/** Where the recording is now. */
const now = () => levels.length * hop - (zero ?? 0);

export async function findInputs() {
  try {
    rec.devices = await listBrowserInputs(true);
    rec.deviceId = (rec.devices.find((d) => d.label === saved.label) ?? rec.devices[0])?.deviceId ?? '';
    await listen();
  } catch (e) {
    rec.error = (e as Error).message;
  }
}

/** Open the chosen input, so its level shows. */
export async function listen() {
  input?.stop();
  rec.listening = false;
  rec.error = '';
  rec.levelDb = -120;
  levels = [];
  const device = rec.devices.find((d) => d.deviceId === rec.deviceId);
  if (!device) return;
  Object.assign(saved, { label: device.label, channel: rec.channel, count: rec.count });
  localStorage.setItem(KEY, JSON.stringify(saved));
  const mine = (input = new BrowserInput(device.deviceId, device.label, rec.channel));
  mine.onMeter = (m) => (rec.levelDb = m.levelDb);
  mine.onScope = onScope;
  mine.onEvent = onEvent;
  mine.onError = (message) => stop(message);
  try {
    const { defaults } = await loadDsp();
    const info = await mine.start({ ...defaults, yinThreshold: 0.15 }, { id: 0, list: [] });
    if (input !== mine) return mine.stop();
    sampleRate = info.sampleRate;
    rec.listening = true;
  } catch (e) {
    if (input === mine) rec.error = (e as Error).message;
  }
}

function onScope(c: ScopeChunk) {
  hop = c.hopFrames;
  for (let k = 0; k < c.level.length; k++) {
    levels[c.first + k] = c.level[k];
    if (c.flags[k] & 1 && rec.phase !== 'idle') rec.clipped = true;
  }
  tick();
}

function onEvent(e: DetectorEvent) {
  if (e.kind === 'onset' && rec.phase === 'playing' && zero != null && e.onsetFrame - zero >= from) onsets.push(e.onsetFrame);
}

/** Highest or lowest level from `a` to `b` ms after a device frame. */
function level(frame: number, a: number, b: number, pick: (...v: number[]) => number): number {
  const i = (ms: number) => Math.max(0, Math.round((frame + (ms / 1000) * sampleRate) / hop));
  return pick(...levels.slice(i(a), i(b)).filter((v) => v !== undefined));
}

const ATTACK_MS = 100;

function tick() {
  if (rec.phase === 'silence' && session && zero != null && toMs(now() - session.silence[0]) >= SILENCE_MS) {
    session.silence[1] = now();
    show(0);
  } else if (rec.phase === 'playing' && listener) {
    const end = levels.length * hop;
    while (onsets.length && toMs(end - onsets[0]) > ATTACK_MS) {
      const f = onsets.shift()!;
      listener.pick(toMs(f - zero!), level(f, -60, 0, Math.min), level(f, 0, ATTACK_MS, Math.max));
      rec.picks = listener.picks;
    }
    if (!onsets.length && listener.done(toMs(now()))) next();
  }
}

/** Save in order. A session that isn't being saved must not go on. */
function post(path: string, data: BodyInit) {
  const id = rec.folder;
  saving = saving.then(async () => {
    try {
      const res = await fetch(`/__chords/${id}/${path}`, { method: 'POST', body: data });
      if (!res.ok) throw new Error(await res.text());
    } catch (e) {
      if (rec.folder === id && rec.phase !== 'done') stop(ai(`Not saved: ${(e as Error).message}`));
    }
  });
}

const saveSession = () => post('session', JSON.stringify(session, null, 1));

function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export async function start() {
  if (!input || !rec.listening) return;
  rec.error = '';
  let recorded: Record<string, number>;
  try {
    recorded = await (await fetch('/__chords/recorded')).json();
  } catch (e) {
    rec.error = (e as Error).message;
    return;
  }
  saved.count = rec.count;
  localStorage.setItem(KEY, JSON.stringify(saved));
  Object.assign(rec, { plan: makePlan(rec.count, recorded, tuning), at: 0, picks: 0, kept: 0, clipped: false, folder: stamp() });
  zero = null;
  session = { sampleRate, input: input.info!.label, silence: [0, 0], takes: [] };
  input.startRecording((samples, first) => {
    if (zero == null) {
      zero = first;
      session!.silence[0] = Math.max(0, now());
    }
    post(`audio?sr=${sampleRate}`, samples as Float32Array<ArrayBuffer>);
  });
  rec.phase = 'silence';
}

/** Ask for chord number `i`, from now. */
function show(i: number) {
  rec.phase = 'playing';
  rec.at = i;
  from = now();
  onsets = [];
  rec.picks = 0;
  const { style, voicing } = rec.plan[i];
  const [a, b] = session!.silence;
  const middle = (...v: number[]) => v.sort((x, y) => x - y)[v.length >> 1] ?? -120;
  listener = new Listener(style, voicing.notes.length, level(zero! + a, 0, toMs(b - a), middle));
}

/** The chord shown is done: save it, and show the next one. */
export function next() {
  if (rec.phase !== 'playing' || !session) return;
  const { style, voicing, order } = $state.snapshot(rec.plan[rec.at]) as Ask;
  const notes = order.map((s) => {
    const { string, fret, midi } = voicing.notes.find((n) => n.string === s)!;
    return { string, fret, midi };
  });
  const take: Take = { style, shape: voicing.shape.id, name: chordName(voicing), notes, from, to: now() };
  session.takes.push(take);
  rec.kept = session.takes.length;
  saveSession();
  skip();
}

/** Go on without saving the chord shown. */
export function skip() {
  if (rec.phase !== 'playing') return;
  if (rec.at + 1 < rec.plan.length) show(rec.at + 1);
  else stop();
}

/** Play the chord shown again, or if it hasn't been started, the one before. What was played of it isn't saved. */
export function redo() {
  if (rec.phase !== 'playing' || !session) return;
  if (rec.picks || rec.at === 0) return show(rec.at);
  const before = rec.plan[rec.at - 1].voicing.shape.id;
  // It has no take if it was skipped.
  if (session.takes.at(-1)?.shape === before) {
    session.takes.pop();
    rec.kept = session.takes.length;
    saveSession();
  }
  show(rec.at - 1);
}

export async function stop(error = '') {
  if (rec.phase === 'idle' || rec.phase === 'done') {
    rec.error = error || rec.error;
    if (error) rec.listening = false;
    return;
  }
  rec.phase = 'done';
  rec.error = error;
  listener = null;
  await input?.stopRecording();
  await saving;
}
