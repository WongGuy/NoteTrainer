// Runs the detector over recorded audio, as fast as it goes, with any settings.
// Used by calibration (in workers, see replayPool.ts) and by its tests.

import type { DspExports } from './dsp';
import { toArray, type DetectorParams } from './params';

export interface ReplayNote {
  /** Frame of the pick, from the start of the recording. */
  frame: number;
  midi: number;
}

export interface Replayed {
  notes: ReplayNote[];
  /** Highest short-term level, dBFS, for each `hopFrames`. */
  level: Float32Array;
  hopFrames: number;
  clipped: boolean;
}

const BLOCK = 128;
const NOTE = 1;

export function replayer(module: WebAssembly.Module, samples: Float32Array, sampleRate: number) {
  const ex = new WebAssembly.Instance(module, {}).exports as unknown as DspExports;
  const stride = ex.nt_event_stride();

  return (params: DetectorParams): Replayed => {
    new Float32Array(ex.memory.buffer, ex.nt_params_ptr(), ex.nt_param_count()).set(toArray(params));
    ex.nt_init(sampleRate); // a new detector: nothing is left from the last run
    // Memory only grows in nt_init, so these stay valid while processing.
    const input = new Float32Array(ex.memory.buffer, ex.nt_input_ptr(), BLOCK);
    const events = new Float64Array(ex.memory.buffer, ex.nt_events_ptr(), 16 * stride);
    const scopeLen = ex.nt_scope_len();
    const scope = new Float32Array(ex.memory.buffer, ex.nt_scope_ptr(), scopeLen * 3);
    const flags = new Uint32Array(ex.memory.buffer, ex.nt_scope_ptr(), scopeLen * 3);
    const hopFrames = ex.nt_scope_hop_frames();

    const notes: ReplayNote[] = [];
    const level = new Float32Array(Math.ceil(samples.length / hopFrames));
    let clipped = false;
    let read = 0;
    for (let i = 0; i < samples.length; i += BLOCK) {
      const block = samples.subarray(i, i + BLOCK);
      input.set(block);
      const n = ex.nt_process(block.length);
      for (let k = 0; k < n; k++) {
        if (events[k * stride] === NOTE) notes.push({ frame: events[k * stride + 1], midi: events[k * stride + 4] });
      }
      const count = ex.nt_scope_count();
      for (; read < count; read++) {
        const j = (read % scopeLen) * 3;
        if (read < level.length) level[read] = scope[j];
        if (flags[j + 2] & 1) clipped = true;
      }
    }
    return { notes, level: level.subarray(0, read), hopFrames, clipped };
  };
}
