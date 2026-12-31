// AudioWorkletProcessor running the Rust detector (WASM) on one input channel.
// Messages out: {type:'events', frame, ev: Float64Array} immediately when the
// detector reports something, and {type:'meter', ...} about 30 times a second.
// While recording (or debug capture), also the raw input: {type:'audio', frame, data, recording}.

import type { DspExports } from './dsp';
import type { AskedWays } from './types';

declare const sampleRate: number;
declare function registerProcessor(name: string, ctor: unknown): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor();
}

interface Options {
  processorOptions: { wasm: ArrayBuffer; params: number[]; ways: AskedWays; channel: number; capture?: boolean };
}

class NtDetector extends AudioWorkletProcessor {
  private ex: DspExports;
  private channel: number;
  private input!: Float32Array;
  private meterEvery: number;
  private sinceMeter = 0;
  private stride: number;
  private scopeRead = 0;
  /** Raw input for recording or debug capture, posted in ~0.25 s chunks. */
  private tap = new Float32Array(Math.round(sampleRate / 4 / 128) * 128);
  private tapLen = 0;
  private capture: boolean;
  private recording = false;

  constructor(options: Options) {
    super();
    const { wasm, params, ways, channel, capture } = options.processorOptions;
    this.capture = !!capture;
    // Synchronous compile is allowed off the main thread.
    const instance = new WebAssembly.Instance(new WebAssembly.Module(wasm), {});
    this.ex = instance.exports as unknown as DspExports;
    this.writeParams(params);
    this.ex.nt_init(sampleRate);
    this.writeWays(ways);
    this.channel = channel;
    this.stride = this.ex.nt_event_stride();
    this.meterEvery = Math.round(sampleRate / 30);
    this.views();
    this.port.onmessage = (e: MessageEvent) => {
      const m = e.data;
      if (m.type === 'params') {
        this.writeParams(m.params);
        this.ex.nt_apply_params();
        this.writeWays(m.ways);
      } else if (m.type === 'channel') {
        this.channel = m.channel;
      } else if (m.type === 'record') {
        this.postTap(); // up to here belongs to what was on before
        this.recording = m.on;
        if (!m.on) this.port.postMessage({ type: 'recorded' });
      }
    };
    this.port.postMessage({ type: 'ready', sampleRate });
  }

  private views() {
    this.input = new Float32Array(this.ex.memory.buffer, this.ex.nt_input_ptr(), this.ex.nt_input_capacity());
  }

  private writeParams(p: number[]) {
    const n = this.ex.nt_param_count();
    new Float32Array(this.ex.memory.buffer, this.ex.nt_params_ptr(), n).set(p.slice(0, n));
  }

  /** Six notes to a chord, 0 for none. */
  private writeWays({ id, list }: AskedWays) {
    const n = Math.min(list.length, this.ex.nt_chords_capacity());
    const rows = new Uint8Array(this.ex.memory.buffer, this.ex.nt_chords_ptr(), n * 6).fill(0);
    for (let i = 0; i < n; i++) rows.set(list[i].slice(0, 6), i * 6);
    this.ex.nt_set_chords(id, n);
  }

  process(inputs: Float32Array[][]): boolean {
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    const data = input[Math.min(this.channel, input.length - 1)];
    if (this.input.buffer !== this.ex.memory.buffer) this.views();
    this.input.set(data);
    const n = this.ex.nt_process(data.length);
    if (this.capture || this.recording) {
      this.tap.set(data, this.tapLen);
      this.tapLen += data.length;
      if (this.tapLen + 128 > this.tap.length) this.postTap();
    }
    if (n > 0) {
      const frame = this.ex.nt_frame_pos();
      const ev = new Float64Array(this.ex.memory.buffer, this.ex.nt_events_ptr(), n * this.stride).slice();
      this.port.postMessage({ type: 'events', frame, ev }, [ev.buffer]);
    }
    this.sinceMeter += data.length;
    if (this.sinceMeter >= this.meterEvery) {
      this.sinceMeter = 0;
      this.port.postMessage({
        type: 'meter',
        frame: this.ex.nt_frame_pos(),
        peak: this.ex.nt_take_peak(),
        level: this.ex.nt_level_db(),
        channels: input.length,
      });
      this.postScope();
    }
    return true;
  }

  /** Send the raw input gathered so far. `frame` is where it ends. */
  private postTap() {
    if (!this.tapLen) return;
    const data = this.tap.slice(0, this.tapLen);
    this.tapLen = 0;
    this.port.postMessage({ type: 'audio', frame: this.ex.nt_frame_pos(), data, recording: this.recording }, [data.buffer]);
  }

  /** New scope points since the last call, as {first, hopFrames, level, onset, flags}. */
  private postScope() {
    const ex = this.ex;
    const len = ex.nt_scope_len();
    const count = ex.nt_scope_count();
    const first = Math.max(this.scopeRead, count - len);
    const n = count - first;
    this.scopeRead = count;
    if (n <= 0) return;
    const base = ex.nt_scope_ptr();
    const f = new Float32Array(ex.memory.buffer, base, len * 3);
    const u = new Uint32Array(ex.memory.buffer, base, len * 3);
    const level = new Float32Array(n);
    const onset = new Float32Array(n);
    const flags = new Uint32Array(n);
    for (let k = 0; k < n; k++) {
      const j = ((first + k) % len) * 3;
      level[k] = f[j];
      onset[k] = f[j + 1];
      flags[k] = u[j + 2];
    }
    this.port.postMessage({ type: 'scope', first, hopFrames: ex.nt_scope_hop_frames(), level, onset, flags }, [
      level.buffer,
      onset.buffer,
      flags.buffer,
    ]);
  }
}

registerProcessor('nt-detector', NtDetector);
