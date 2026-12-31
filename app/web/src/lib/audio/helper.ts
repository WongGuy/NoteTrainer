// Client for the local Windows helper (nt-helper.exe), which runs the same detector
// natively on an ASIO device and streams results over a WebSocket on 127.0.0.1.
//
// Protocol v1 (JSON text frames unless noted):
//   page -> helper: hello, open {device, channel, bufferSize|null, params}, params {params, chords},
//                   close, fake_pluck {midi, amp?, voice?} (fake device only)
//   helper -> page: hello {version, fake, devices[]}, opened {...}, events {frame, events[][]},
//                   closed, error {code, message}
//   helper -> page binary meter: u8 type=1, u8 0, u16 callbackFrames, u32 dropouts,
//                   f64 frame, f32 peak, f32 levelDb   (little-endian, 24 bytes)
//   helper -> page binary scope: u8 type=2, u8 0, u16 count, u32 hopFrames, f64 firstIndex,
//                   then count x (f32 levelDb, f32 onsetDb, u32 flags)

import type { DetectorParams } from './params';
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

export const HELPER_PROTOCOL = 1;
export const DEFAULT_HELPER_PORT = 8766;

export interface HelperDevice {
  name: string;
  inputs: number;
  defaultSampleRate: number;
  bufferSize: { min: number; max: number } | null;
}

export interface HelperHello {
  version: number;
  fake: boolean;
  devices: HelperDevice[];
}

type Msg = Record<string, unknown> & { type: string };

class HelperSocket {
  ws: WebSocket;
  private waiters: { type: string; resolve: (m: Msg) => void; reject: (e: Error) => void }[] = [];
  onMessage: (m: Msg) => void = () => {};
  onBinary: (d: ArrayBuffer) => void = () => {};
  onClose: (reason: string) => void = () => {};

  constructor(port: number) {
    this.ws = new WebSocket(`ws://127.0.0.1:${port}`);
    this.ws.binaryType = 'arraybuffer';
    this.ws.onmessage = (e) => {
      if (typeof e.data !== 'string') return this.onBinary(e.data as ArrayBuffer);
      const m = JSON.parse(e.data) as Msg;
      const i = this.waiters.findIndex((w) => w.type === m.type || m.type === 'error');
      if (i >= 0) {
        const [w] = this.waiters.splice(i, 1);
        if (m.type === 'error' && w.type !== 'error') w.reject(new Error(String(m.message)));
        else w.resolve(m);
        return;
      }
      this.onMessage(m);
    };
    this.ws.onclose = () => {
      this.waiters.forEach((w) => w.reject(new Error('The helper closed the connection.')));
      this.waiters = [];
      this.onClose('closed');
    };
  }

  opened(timeoutMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Helper not reachable.')), timeoutMs);
      this.ws.onopen = () => {
        clearTimeout(t);
        resolve();
      };
      this.ws.onerror = () => {
        clearTimeout(t);
        reject(new Error('Helper not reachable.'));
      };
    });
  }

  send(m: Msg) {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  request(m: Msg, replyType: string, timeoutMs = 8000): Promise<Msg> {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`Helper did not answer "${m.type}"`)), timeoutMs);
      this.waiters.push({
        type: replyType,
        resolve: (x) => {
          clearTimeout(t);
          resolve(x);
        },
        reject: (e) => {
          clearTimeout(t);
          reject(e);
        },
      });
      this.send(m);
    });
  }

  close() {
    this.ws.onclose = null;
    this.ws.close();
  }
}

/** Ask a running helper for its devices. Returns null if no helper answers. */
export async function probeHelper(port: number): Promise<HelperHello | null> {
  const s = new HelperSocket(port);
  try {
    await s.opened(1500);
    const hello = (await s.request({ type: 'hello', version: HELPER_PROTOCOL }, 'hello', 4000)) as unknown as HelperHello;
    return hello;
  } catch {
    return null;
  } finally {
    s.close();
  }
}

function decodeScope(v: DataView): ScopeChunk {
  const n = Math.min(v.getUint16(2, true), Math.floor((v.byteLength - 16) / 12));
  const c: ScopeChunk = {
    first: v.getFloat64(8, true),
    hopFrames: v.getUint32(4, true),
    level: new Float32Array(n),
    onset: new Float32Array(n),
    flags: new Uint32Array(n),
  };
  for (let k = 0; k < n; k++) {
    const o = 16 + k * 12;
    c.level[k] = v.getFloat32(o, true);
    c.onset[k] = v.getFloat32(o + 4, true);
    c.flags[k] = v.getUint32(o + 8, true);
  }
  return c;
}

export class HelperInput implements AudioInput {
  info: InputInfo | null = null;
  onEvent: (e: DetectorEvent) => void = () => {};
  onMeter: (m: MeterReading) => void = () => {};
  onScope: (c: ScopeChunk) => void = () => {};
  onError: (message: string) => void = () => {};
  private sock: HelperSocket | null = null;
  private clock: FrameClock | null = null;
  private stopped = false;

  constructor(
    private port: number,
    private device: string,
    private channel: number,
    private bufferSize: number | null,
  ) {}

  async start(params: DetectorParams, ways: AskedWays): Promise<InputInfo> {
    const s = new HelperSocket(this.port);
    this.sock = s;
    await s.opened(2000);
    const hello = (await s.request({ type: 'hello', version: HELPER_PROTOCOL }, 'hello')) as unknown as HelperHello;
    if (hello.version !== HELPER_PROTOCOL) {
      throw new Error(`Helper speaks protocol v${hello.version}; this page needs v${HELPER_PROTOCOL}. Update the helper.`);
    }
    const o = await s.request(
      { type: 'open', device: this.device, channel: this.channel, bufferSize: this.bufferSize, params, chords: ways },
      'opened',
      15000,
    );
    const sampleRate = Number(o.sampleRate);
    const latFrames = o.inputLatencyFrames == null ? null : Number(o.inputLatencyFrames);
    const inputLatencyMs = latFrames == null ? null : (latFrames / sampleRate) * 1000;
    this.clock = new FrameClock(sampleRate, inputLatencyMs ?? 0);
    const clock = this.clock;
    s.onMessage = (m) => {
      const now = performance.now();
      if (m.type === 'events') {
        clock.observe(Number(m.frame), now);
        for (const ev of decodeEvents((m.events as number[][]).flat(), clock, now)) this.onEvent(ev);
      } else if (m.type === 'error') {
        this.onError(String(m.message));
      } else if (m.type === 'closed') {
        if (!this.stopped) this.onError('The helper closed the audio device.');
      }
    };
    s.onBinary = (buf) => {
      if (buf.byteLength < 16) return;
      const v = new DataView(buf);
      if (v.getUint8(0) === 2) return this.onScope(decodeScope(v));
      if (v.getUint8(0) !== 1 || buf.byteLength < 24) return;
      const callbackFrames = v.getUint16(2, true);
      const dropouts = v.getUint32(4, true);
      clock.observe(v.getFloat64(8, true));
      if (this.info) this.info.blockFrames = callbackFrames || this.info.blockFrames;
      this.onMeter({ peak: v.getFloat32(16, true), levelDb: v.getFloat32(20, true), dropouts });
    };
    s.onClose = () => {
      if (!this.stopped) this.onError('Lost connection to the helper.');
    };
    this.info = {
      kind: 'helper',
      label: String(o.device),
      sampleRate,
      blockFrames: o.callbackFrames == null ? null : Number(o.callbackFrames),
      inputLatencyMs,
      channels: Number(o.inputChannels ?? 1),
    };
    return this.info;
  }

  setParams(params: DetectorParams, ways: AskedWays) {
    // A helper from before `chords` passes it over, and hears picks but no strums of them.
    this.sock?.send({ type: 'params', params, chords: ways });
  }

  /** Fake device only: pluck a synthesized string now (used by tests and the demo). */
  fakePluck(midi: number, amp = 0.3, voice = 0) {
    this.sock?.send({ type: 'fake_pluck', midi, amp, voice });
  }

  stop() {
    this.stopped = true;
    this.sock?.send({ type: 'close' });
    this.sock?.close();
    this.sock = null;
  }
}
