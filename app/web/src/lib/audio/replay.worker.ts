// One replay worker: gets the detector and the recording once, then settings to try.

import type { DetectorParams } from './params';
import { replayer, type Replayed } from './replay';

export type ReplaySetup = { wasm: ArrayBuffer; samples: Float32Array; sampleRate: number };
export type ReplayJob = { id: number; params: DetectorParams };
export type ReplayDone = { id: number; out: Replayed };

let run: ((p: DetectorParams) => Replayed) | null = null;

self.onmessage = (e: MessageEvent<ReplaySetup | ReplayJob>) => {
  const m = e.data;
  if ('wasm' in m) run = replayer(new WebAssembly.Module(m.wasm), m.samples, m.sampleRate);
  else self.postMessage({ id: m.id, out: run!(m.params) } satisfies ReplayDone);
};
