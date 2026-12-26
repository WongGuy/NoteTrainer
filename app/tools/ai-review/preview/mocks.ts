// Stands in for everything outside the page, so each scene looks the same on
// any computer: the API, saved settings, the ASIO helper, the microphone list
// and the note detector.

import { boxSize, latestPerSize, type FretTry } from '../../../shared/fretboard';
import type { InstrumentId } from '../../../shared/instruments';
import { fretStepsFromRecords, fretTalliesFromRecords, shapeStepsFromRecords, statsFromRecords } from '../../../shared/stats';
import { DEFAULT_SYNCED, type AttemptRecord, type StatsRange, type TallyBy } from '../../../shared/types';
import type { Scene } from './scenes';

const real = { fetch: window.fetch.bind(window), WebSocket: window.WebSocket, setTimeout: window.setTimeout.bind(window) };
const never = new Promise<never>(() => {});

function storage(seed: Record<string, unknown>): Storage {
  const m = new Map(Object.entries(seed).map(([k, v]) => [k, JSON.stringify(v)]));
  return {
    get length() {
      return m.size;
    },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
    clear: () => m.clear(),
  };
}

export const HELPER_DEVICE = 'Focusrite USB ASIO';
const RATE = 48_000;
const HOP = 240;

/** The helper, answering the protocol in lib/audio/helper.ts. */
function helperSocket(scene: Scene) {
  const mode = scene.helper ?? 'on';
  return class FakeSocket {
    static readonly OPEN = 1;
    readyState = 0;
    binaryType = '';
    onopen: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onclose: (() => void) | null = null;
    onmessage: ((e: { data: unknown }) => void) | null = null;
    private timer = 0;
    private frame = 7 * RATE;

    constructor(public url: string) {
      if (mode === 'hang') return;
      real.setTimeout(() => {
        if (mode === 'off') return this.onerror?.();
        this.readyState = 1;
        this.onopen?.();
      }, 5);
    }

    private reply(m: unknown) {
      real.setTimeout(() => this.onmessage?.({ data: JSON.stringify(m) }), 5);
    }

    send(data: string) {
      const m = JSON.parse(data) as { type: string; device?: string };
      if (m.type === 'hello') {
        this.reply({
          type: 'hello',
          version: 1,
          fake: scene.fakeHelper ?? false,
          devices: [{ name: HELPER_DEVICE, inputs: 2, defaultSampleRate: RATE, bufferSize: { min: 32, max: 512 } }],
        });
      } else if (m.type === 'open') {
        this.reply({ type: 'opened', device: m.device, sampleRate: RATE, callbackFrames: 64, inputLatencyFrames: 128, inputChannels: 2 });
        real.setTimeout(() => this.play(), 30);
      }
    }

    /** What the last seconds sounded like, then the level meter for as long as it is open. */
    private play() {
      if (mode !== 'silent') {
        const points = this.frame / HOP;
        this.scope(0, points);
        const picks = [1, 1.5, 2.6, 3.6, 4.6, 5.6].map((s) => (s + 0.6) * RATE);
        const kinds = [1, 5, 2, 1, 1, 1];
        const events = picks.flatMap((f, i) => {
          const heard = [kinds[i], f, f + 720, 110, 45 + i, 0.98, -18];
          // The fourth has no pick of its own: a note heard from a pitch change.
          return i === 3 ? [heard] : [[4, f, f, 0, 0, 0, -18], heard];
        });
        if (scene.tuner !== undefined) events.push([3, this.frame, this.frame, 110, 45 + scene.tuner / 100, 0.99, -18]);
        this.onmessage?.({ data: JSON.stringify({ type: 'events', frame: this.frame, events: scene.notes === false ? [] : events }) });
      }
      const tick = () => {
        const b = new DataView(new ArrayBuffer(24));
        b.setUint8(0, 1);
        b.setUint16(2, 64, true);
        b.setUint32(4, 0, true);
        b.setFloat64(8, this.frame, true);
        b.setFloat32(16, 0.2, true);
        b.setFloat32(20, -24, true);
        this.onmessage?.({ data: b.buffer });
        // The tuner calls a note stale after a second without a new reading.
        if (scene.tuner !== undefined)
          this.onmessage?.({
            data: JSON.stringify({
              type: 'events',
              frame: this.frame,
              events: [[3, this.frame, this.frame, 110, 45 + scene.tuner / 100, 0.99, -18]],
            }),
          });
        if (scene.clipping) this.scope(this.frame / HOP - 1, 1, 1);
      };
      tick();
      this.timer = window.setInterval(tick, 200);
    }

    private scope(first: number, count: number, flag = 0) {
      const b = new DataView(new ArrayBuffer(16 + count * 12));
      b.setUint8(0, 2);
      b.setUint16(2, count, true);
      b.setUint32(4, HOP, true);
      b.setFloat64(8, first, true);
      for (let k = 0; k < count; k++) {
        const since = ((((first + k) * HOP) / RATE + 0.4) % 1) * 1000;
        const o = 16 + k * 12;
        b.setFloat32(o, Math.max(-78, -14 - since / 14), true);
        b.setFloat32(o + 4, since < 40 ? 16 - since / 3 : 0, true);
        b.setUint32(o + 8, flag, true);
      }
      this.onmessage?.({ data: b.buffer });
    }

    close() {
      clearInterval(this.timer);
      this.readyState = 3;
    }
  };
}

function api(scene: Scene, records: AttemptRecord[], method: string, url: URL): { status?: number; body: unknown } | 'hang' {
  const over = scene.api?.[`${method} ${url.pathname}`];
  if (over) return over;
  const q = url.searchParams;
  const tz = Number(q.get('tz') ?? 0);
  const inst = q.get('instrument') ?? 'guitar';
  const range = (q.get('range') ?? 'all') as StatsRange;
  switch (url.pathname) {
    case '/api/me':
      return scene.user ? { body: { username: 'turtle' } } : { status: 401, body: {} };
    case '/api/settings':
      return { body: { settings: null, updatedAt: 0 } };
    case '/api/stats':
      return { body: statsFromRecords(records, range, tz) };
    case '/api/fretboard': {
      const tries = records
        .filter((a) => a.mode === 'fretboard' && inst === 'guitar')
        .map((a): FretTry => ({
          string: a.string!,
          fret: a.fret!,
          name: a.root,
          at: a.at,
          ms: a.responseMs,
          interrupted: a.interrupted,
          wrong: a.wrong.length,
          size: boxSize(a.box!),
        }));
      return { body: { tries: latestPerSize(tries, 200) } };
    }
    case '/api/intervals':
      return { body: { tries: [] } };
    case '/api/intervals/steps':
      return {
        body: {
          steps: shapeStepsFromRecords(records, inst as InstrumentId, q.get('names') === '1', (q.get('by') ?? 'day') as TallyBy, range, tz),
        },
      };
    case '/api/fretboard/tallies':
      return { body: fretTalliesFromRecords(records, inst, (q.get('by') ?? 'day') as TallyBy, range, tz) };
    case '/api/fretboard/steps':
      return {
        body: {
          steps: fretStepsFromRecords(records, inst, q.get('size') ?? '', q.get('names') === '1', (q.get('by') ?? 'day') as TallyBy, range, tz),
        },
      };
    default:
      return { body: { ok: true } };
  }
}

/** The detector's defaults, by its own names, in the order the page reads them. */
const DETECTOR = [440, 70, 1400, -60, 7, 1, 2, 40, 40, 3, 0.03, 3, 2.5, 150, 0, 0, 1, 6, 0, 120];

export function install(scene: Scene, records: AttemptRecord[]) {
  const helper = { kind: 'helper', device: HELPER_DEVICE, channel: 0, bufferSize: 64 };
  const input = scene.input === 'browser' ? { kind: 'browser', deviceId: 'mic', label: 'Analogue 1 + 2', channel: 0 } : scene.input === null ? null : helper;
  const set = (name: string, value: unknown) => Object.defineProperty(window, name, { value, configurable: true, writable: true });
  set(
    'localStorage',
    storage({
      'nt.inputs': { guitar: input, bass: null },
      'nt.synced': { ...DEFAULT_SYNCED, instruments: ['guitar', 'bass'], ...scene.synced },
      'nt.syncedAt': 1,
      ...(scene.changed ? { 'nt.params': { [`helper:${HELPER_DEVICE}`]: { gateDb: -48, onsetDb: 10 } } } : {}),
      ...(scene.colorModel ? { 'nt.colorModel': scene.colorModel } : {}),
    }),
  );
  set('sessionStorage', storage(scene.user ? {} : { 'nt.guest.attempts': records }));

  set('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (url.pathname === '/nt_dsp.wasm') return scene.detector === 'hang' ? never : new Response(new ArrayBuffer(8));
    if (!url.pathname.startsWith('/api/')) return real.fetch(input, init);
    const r = api(scene, records, init?.method ?? 'GET', url);
    return r === 'hang' ? never : new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  });
  WebAssembly.instantiate = (async () => {
    const memory = { buffer: new Float32Array(DETECTOR).buffer };
    return { instance: { exports: { memory, nt_default_params() {}, nt_param_count: () => DETECTOR.length, nt_params_ptr: () => 0 } } };
  }) as unknown as typeof WebAssembly.instantiate;

  const Helper = helperSocket(scene);
  set(
    'WebSocket',
    new Proxy(real.WebSocket, {
      construct: (target, [url, ...rest]: [string, ...unknown[]]) =>
        String(url).startsWith('ws://127.0.0.1') ? new Helper(url) : new (target as unknown as new (...a: unknown[]) => object)(url, ...rest),
    }),
  );
  // Timers that would end what the scene shows (e.g. "Copied") never fire.
  if (scene.hold) set('setTimeout', (fn: TimerHandler, ms?: number, ...a: unknown[]) => (scene.hold!.includes(ms ?? 0) ? 0 : real.setTimeout(fn, ms, ...a)));

  const mic = (label: string, deviceId: string) => ({ kind: 'audioinput', deviceId, label, groupId: '' });
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: Object.assign(new EventTarget(), {
      enumerateDevices: async () => (scene.micNames === false ? [mic('', '')] : [mic('Analogue 1 + 2', 'mic'), mic('MacBook Pro Microphone', 'built-in')]),
      getUserMedia: () => never,
    }),
  });
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async () => (scene.clipboard === false ? Promise.reject(new Error('blocked')) : undefined) },
  });
}
