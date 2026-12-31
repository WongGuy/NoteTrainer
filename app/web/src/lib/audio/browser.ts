// Browser audio input: getUserMedia -> AudioWorklet running the WASM detector.

import workletUrl from './worklet.ts?worker&url';
import { loadDsp, toArray, type DetectorParams } from './params';
import { capAudio, capAudioStart, capturing } from '../debug/capture';
import {
  FrameClock,
  decodeEvents,
  type AskedWays,
  type AudioInput,
  type DetectorEvent,
  type InputInfo,
  type MeterReading,
  type ScopeChunk,
} from './types';

/**
 * Audio buffer, seconds. With the smallest one (0) the audio thread has no slack: running
 * a few ms late loses input, and the click that leaves can read as a pick
 * (example_audio/example-lost-samples.wav). Costs at most this much delay in showing a note.
 */
const BUFFER_S = 0.02;

export interface BrowserDevice {
  deviceId: string;
  label: string;
  /** False: the browser hides its name, so `label` is only a number. */
  named: boolean;
}

/** Audio inputs the browser can see. Asks for microphone permission if labels are hidden. */
export async function listBrowserInputs(askPermission = false): Promise<BrowserDevice[]> {
  let devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
  if (askPermission && devices.every((d) => !d.label)) {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true });
    s.getTracks().forEach((t) => t.stop());
    devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
  }
  return devices
    .filter((d) => d.deviceId !== 'communications')
    .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Input ${i + 1}`, named: !!d.label }));
}

export class BrowserInput implements AudioInput {
  info: InputInfo | null = null;
  onEvent: (e: DetectorEvent) => void = () => {};
  onMeter: (m: MeterReading) => void = () => {};
  onScope: (c: ScopeChunk) => void = () => {};
  onError: (message: string) => void = () => {};
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private node: AudioWorkletNode | null = null;
  private clock: FrameClock | null = null;
  private onAudio: ((samples: Float32Array, first: number) => void) | null = null;
  private onRecorded: (() => void) | null = null;

  constructor(
    private deviceId: string,
    private label: string,
    private channel: number,
  ) {}

  async start(params: DetectorParams, ways: AskedWays): Promise<InputInfo> {
    const dsp = await loadDsp();
    // Every browser "improvement" adds delay or changes the sound: turn them all off.
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: this.deviceId ? { exact: this.deviceId } : undefined,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: { ideal: 2 },
      },
    });
    // Render without an output device, so a slow (e.g. Bluetooth) output can't
    // throttle input processing. Fall back to the default output if unsupported.
    try {
      this.ctx = new AudioContext({ latencyHint: BUFFER_S, sinkId: { type: 'none' } } as AudioContextOptions);
    } catch {
      this.ctx = new AudioContext({ latencyHint: BUFFER_S });
    }
    const ctx = this.ctx;
    this.resumeWhenAllowed(ctx);
    await ctx.audioWorklet.addModule(workletUrl);
    const src = ctx.createMediaStreamSource(this.stream);
    const node = new AudioWorkletNode(ctx, 'nt-detector', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 2,
      channelCountMode: 'explicit',
      channelInterpretation: 'discrete',
      processorOptions: { wasm: dsp.bytes.slice(0), params: toArray(params), ways, channel: this.channel, capture: capturing },
    });
    this.node = node;
    const track = this.stream.getAudioTracks()[0];
    const settings = track.getSettings() as MediaTrackSettings & { latency?: number };
    const inputLatencyMs = typeof settings.latency === 'number' ? settings.latency * 1000 : null;
    this.clock = new FrameClock(ctx.sampleRate, inputLatencyMs ?? 0);
    const clock = this.clock;
    const capSeg = capturing ? capAudioStart(ctx.sampleRate, { label: this.label || track.label, settings, inputLatencyMs, channel: this.channel }) : 0;
    node.port.onmessage = (e: MessageEvent) => {
      const now = performance.now();
      const m = e.data;
      if (m.type === 'events') {
        clock.observe(m.frame, now);
        for (const ev of decodeEvents(m.ev, clock, now)) this.onEvent(ev);
      } else if (m.type === 'meter') {
        clock.observe(m.frame, now);
        if (this.info) this.info.channels = m.channels;
        this.onMeter({ peak: m.peak, levelDb: m.level, dropouts: 0 });
      } else if (m.type === 'audio') {
        if (m.recording) this.onAudio?.(m.data, m.frame - m.data.length);
        if (capturing) capAudio(capSeg, ctx.sampleRate, m.data);
      } else if (m.type === 'recorded') {
        this.onRecorded?.();
      } else if (m.type === 'scope') {
        this.onScope(m as ScopeChunk);
      }
    };
    src.connect(node);
    node.connect(ctx.destination); // outputs silence; keeps the graph running
    if (ctx.state !== 'running') await ctx.resume();
    track.addEventListener('ended', () => this.onError('The input device was disconnected'));
    this.info = {
      kind: 'browser',
      label: this.label || track.label,
      sampleRate: ctx.sampleRate,
      blockFrames: 128,
      inputLatencyMs,
      channels: settings.channelCount ?? 1,
    };
    return this.info;
  }

  setParams(params: DetectorParams, ways: AskedWays) {
    this.node?.port.postMessage({ type: 'params', params: toArray(params), ways });
  }

  startRecording(onAudio: (samples: Float32Array, first: number) => void) {
    this.onAudio = onAudio;
    this.node?.port.postMessage({ type: 'record', on: true });
  }

  stopRecording(): Promise<void> {
    const { onAudio } = this;
    return new Promise((resolve) => {
      const done = () => {
        if (this.onAudio === onAudio) this.onAudio = null; // unless a new recording has started
        this.onRecorded = null;
        resolve();
      };
      if (!this.node) return done();
      this.onRecorded = done;
      this.node.port.postMessage({ type: 'record', on: false });
    });
  }

  /**
   * Chrome lets audio run without a click while the page is recording from an
   * allowed microphone, so this starts listening on page load. A browser that
   * still holds the context until the user interacts gets resumed on the first
   * click or key instead.
   */
  private resumeWhenAllowed(ctx: AudioContext) {
    if (ctx.state !== 'suspended') return;
    void ctx.resume().catch(() => {});
    const opts = { capture: true } as const;
    const kick = () => {
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
      if (ctx.state !== 'suspended') this.dropResume?.();
    };
    window.addEventListener('pointerdown', kick, opts);
    window.addEventListener('keydown', kick, opts);
    this.dropResume = () => {
      window.removeEventListener('pointerdown', kick, opts);
      window.removeEventListener('keydown', kick, opts);
      this.dropResume = null;
    };
    ctx.addEventListener('statechange', () => {
      if (ctx.state !== 'suspended') this.dropResume?.();
    });
  }
  private dropResume: (() => void) | null = null;

  stop() {
    this.dropResume?.();
    this.onRecorded?.();
    this.node?.port.close();
    this.node?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close();
    this.node = null;
    this.stream = null;
    this.ctx = null;
  }
}
