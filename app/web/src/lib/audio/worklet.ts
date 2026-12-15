// AudioWorkletProcessor running the Rust detector (WASM) on one input channel.
// Messages out: {type:'events', frame, ev: Float64Array} immediately when the
// detector reports something, and {type:'meter', ...} about 30 times a second.

declare const sampleRate: number;
declare function registerProcessor(name: string, ctor: unknown): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor();
}

interface DspExports {
  memory: WebAssembly.Memory;
  nt_param_count(): number;
  nt_params_ptr(): number;
  nt_init(sr: number): void;
  nt_apply_params(): void;
  nt_input_ptr(): number;
  nt_input_capacity(): number;
  nt_events_ptr(): number;
  nt_event_stride(): number;
  nt_process(n: number): number;
  nt_take_peak(): number;
  nt_level_db(): number;
  nt_frame_pos(): number;
  nt_scope_ptr(): number;
  nt_scope_len(): number;
  nt_scope_count(): number;
  nt_scope_hop_frames(): number;
}

interface Options {
  processorOptions: { wasm: ArrayBuffer; params: number[]; channel: number; capture?: boolean };
}

class NtDetector extends AudioWorkletProcessor {
  private ex: DspExports;
  private channel: number;
  private input!: Float32Array;
  private meterEvery: number;
  private sinceMeter = 0;
  private stride: number;
  private scopeRead = 0;
  /** Debug capture: raw input, posted in ~0.25 s chunks. */
  private tap: Float32Array | null = null;
  private tapLen = 0;

  constructor(options: Options) {
    super();
    const { wasm, params, channel, capture } = options.processorOptions;
    if (capture) this.tap = new Float32Array(Math.round(sampleRate / 4 / 128) * 128);
    // Synchronous compile is allowed off the main thread.
    const instance = new WebAssembly.Instance(new WebAssembly.Module(wasm), {});
    this.ex = instance.exports as unknown as DspExports;
    this.writeParams(params);
    this.ex.nt_init(sampleRate);
    this.channel = channel;
    this.stride = this.ex.nt_event_stride();
    this.meterEvery = Math.round(sampleRate / 30);
    this.views();
    this.port.onmessage = (e: MessageEvent) => {
      const m = e.data;
      if (m.type === 'params') {
        this.writeParams(m.params);
        this.ex.nt_apply_params();
      } else if (m.type === 'channel') {
        this.channel = m.channel;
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

  process(inputs: Float32Array[][]): boolean {
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    const data = input[Math.min(this.channel, input.length - 1)];
    if (this.input.buffer !== this.ex.memory.buffer) this.views();
    this.input.set(data);
    const n = this.ex.nt_process(data.length);
    if (this.tap) {
      this.tap.set(data, this.tapLen);
      this.tapLen += data.length;
      if (this.tapLen + 128 > this.tap.length) {
        const chunk = this.tap.slice(0, this.tapLen);
        this.port.postMessage({ type: 'audio', frame: this.ex.nt_frame_pos(), data: chunk }, [chunk.buffer]);
        this.tapLen = 0;
      }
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
