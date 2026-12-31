import type { DetectorParams } from './params';

/** 'repeat': a pick that gave the same note as the pick just before it (within the
 * repeat window), so it is treated as part of that pick, not as a new note.
 * 'chord': the chord asked for (see askChord and askWays), strummed; 'wrong-chord': that chord strummed
 * with one note wrong, `midi`. */
export type DetectorKind = 'note' | 'unpitched' | 'pitch' | 'onset' | 'repeat' | 'chord' | 'wrong-chord';
const KINDS: Record<number, DetectorKind> = { 1: 'note', 2: 'unpitched', 3: 'pitch', 4: 'onset', 5: 'repeat', 6: 'chord', 7: 'wrong-chord' };

/** A detector event with its times mapped onto performance.now(). */
export interface DetectorEvent {
  kind: DetectorKind;
  /** When the string was picked (input latency removed where known). */
  pluckMs: number;
  /** When the detector decided (same clock). */
  emitMs: number;
  /** Detector decision time minus pick time, ms: the detector's own delay. */
  detectMs: number;
  /** When the page received the event. */
  receivedMs: number;
  /** Device frame of the pick (stream clock, for the scope). */
  onsetFrame: number;
  midi: number;
  freqHz: number;
  clarity: number;
  levelDb: number;
  /** 'chord', of one that may be played in many ways (askWays): the notes of the one played. */
  notes?: readonly number[];
}

/** Every way to play the chord asked for, as MIDI notes: a strum may be any of them. Its events say which, by `id` and place. */
export interface AskedWays {
  id: number;
  list: readonly (readonly number[])[];
}

export interface InputInfo {
  kind: 'browser' | 'helper';
  label: string;
  sampleRate: number;
  /** Frames per audio callback, if known. */
  blockFrames: number | null;
  /** Input latency reported by the driver/browser, ms. */
  inputLatencyMs: number | null;
  channels: number;
}

export interface MeterReading {
  peak: number;
  levelDb: number;
  dropouts: number;
}

/**
 * A run of the detector's scope trace (one point per few ms). Point k covers device
 * frames (first + k) * hopFrames onward.
 */
export interface ScopeChunk {
  first: number;
  hopFrames: number;
  /** Highest short-term level, dBFS (after input gain). */
  level: Float32Array;
  /** Strongest pick signal: rise of the fast level over the slow one, dB. */
  onset: Float32Array;
  /** Bit 0: the raw input clipped. */
  flags: Uint32Array;
}

export interface AudioInput {
  readonly info: InputInfo | null;
  start(params: DetectorParams, ways: AskedWays): Promise<InputInfo>;
  setParams(params: DetectorParams, ways: AskedWays): void;
  stop(): void;
  /**
   * Hand over the raw input as well, in order; `first` is the device frame of `samples[0]`.
   * Missing where the input can't (the ASIO helper).
   */
  startRecording?(onAudio: (samples: Float32Array, first: number) => void): void;
  /** Resolves once the last samples have been handed over. */
  stopRecording?(): Promise<void>;
  onEvent: (e: DetectorEvent) => void;
  onMeter: (m: MeterReading) => void;
  onScope: (c: ScopeChunk) => void;
  onError: (message: string) => void;
}

/**
 * Maps an audio frame counter onto performance.now(). Each message carries the
 * frame count at send time; the smallest (receive time - frame time) seen is the
 * least-delayed delivery, which pins the mapping. It may creep up slowly so clock
 * drift between the audio device and the PC is followed.
 */
export class FrameClock {
  private offset = Number.POSITIVE_INFINITY;
  private last = 0;
  constructor(
    public sampleRate: number,
    public inputLatencyMs = 0,
  ) {}

  observe(frame: number, receivedMs = performance.now()) {
    const o = receivedMs - (frame / this.sampleRate) * 1000;
    if (!Number.isFinite(this.offset)) this.offset = o;
    else this.offset = Math.min(o, this.offset + (receivedMs - this.last) * 0.0005);
    this.last = receivedMs;
  }

  toPerf(frame: number): number {
    return (frame / this.sampleRate) * 1000 + this.offset - this.inputLatencyMs;
  }
}

/** Decode the detector's flat event array: [kind, onset, emit, freq, midi, clarity, level] x n. */
export function decodeEvents(ev: ArrayLike<number>, clock: FrameClock, receivedMs: number): DetectorEvent[] {
  const out: DetectorEvent[] = [];
  for (let i = 0; i + 6 < ev.length; i += 7) {
    const kind = KINDS[ev[i]];
    if (!kind) continue;
    const onset = ev[i + 1];
    const emit = ev[i + 2];
    out.push({
      kind,
      pluckMs: clock.toPerf(onset),
      emitMs: clock.toPerf(emit),
      detectMs: ((emit - onset) / clock.sampleRate) * 1000,
      receivedMs,
      onsetFrame: onset,
      freqHz: ev[i + 3],
      midi: ev[i + 4],
      clarity: ev[i + 5],
      levelDb: ev[i + 6],
    });
  }
  return out;
}
