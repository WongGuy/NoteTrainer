import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PARAM_KEYS, type DetectorParams } from '../web/src/lib/audio/params';
import { replayer, type Replayed, type ReplayNote } from '../web/src/lib/audio/replay';
import { calibrate, gateFor, join, noiseLevel, octaveOff, score, sensitive, type Recording } from '../web/src/lib/calibrate';

const at = (s: number) => s * 1000;
const note = (s: number, midi: number): ReplayNote => ({ frame: at(s), midi });

/** 1 kHz, so a frame is a millisecond: E2 at 4 s and A2 at 5 s, E2 softly at 11 s, a hand from 20 s. */
const rec: Recording = {
  sampleRate: 1000,
  silence: [0, at(3)],
  normal: { span: [at(3), at(10)], picks: [note(4, 40), note(5, 45)], skipped: [50] },
  soft: { span: [at(10), at(18)], picks: [note(11, 40)], skipped: [] },
  hand: [at(20), at(25)],
};
const perfect = [note(4.01, 40.2), note(5.1, 45), note(11, 40)];

describe('scoring', () => {
  it('counts what was picked', () => {
    expect(score(perfect, rec)).toEqual({ picks: 3, heard: 3, octave: 0, extra: 0, double: 0 });
    expect(score([], rec)).toEqual({ picks: 3, heard: 0, octave: 0, extra: 0, double: 0 });
  });
  it('tells doubles, wrong octaves and made-up notes apart', () => {
    expect(score([...perfect, note(4.2, 40)], rec)).toMatchObject({ heard: 3, extra: 1, double: 1 });
    expect(score([note(4, 52), ...perfect.slice(1)], rec)).toMatchObject({ heard: 3, octave: 1, extra: 0 });
    expect(score([...perfect, note(6, 47), note(21, 60), note(1, 47)], rec)).toMatchObject({ heard: 3, extra: 3, double: 0 });
  });
  it('leaves out skipped strings, earlier tries at a string, and the time between steps', () => {
    expect(score([...perfect, note(6, 50), note(3.4, 40), note(19, 60)], rec).extra).toBe(0);
  });
  it('allows for a string out of tune, not for another note', () => {
    expect([40.6, 39.4, 52.3, 28, 41, 47].map((m) => octaveOff(m, 40))).toEqual([0, 0, 12, -12, null, null]);
  });
});

describe('joining the steps', () => {
  /** 10 frames each from frame 100, every sample its own frame number. */
  const chunks = Array.from({ length: 10 }, (_, i) => ({ first: 100 + i * 10, samples: Float32Array.from({ length: 10 }, (_, k) => 100 + i * 10 + k) }));
  it('leaves out the time between them, and finds every frame again', () => {
    const { samples, at } = join(chunks, [[112, 118], [165, 175]], 5);
    expect([...new Set([...samples].map((x) => Math.floor(x / 10) * 10))]).toEqual([100, 110, 160, 170]);
    for (const f of [112, 117, 165, 174]) expect(samples[at(f)]).toBe(f);
  });
});

describe('noise gate', () => {
  it('goes between the noise and the softest note, and stays if it is there', () => {
    expect(gateFor(-70, -30, -80)).toEqual({ gateDb: -51, tooQuiet: false });
    expect(gateFor(-70, -30, -60)).toEqual({ gateDb: -60, tooQuiet: false });
  });
  it('stays under notes that are about as quiet as the noise', () => {
    const { gateDb, tooQuiet } = gateFor(-50, -45, -60);
    expect(tooQuiet).toBe(true);
    expect(gateDb).toBeLessThanOrEqual(-48);
  });
  it('ignores a knock during the silence', () => {
    expect(noiseLevel([...Array(95).fill(-70), ...Array(5).fill(-10)])).toBe(-70);
  });
});

// ---- On the recordings in example_audio/, through the built detector ----

const url = (p: string) => new URL(p, import.meta.url);
const WASM = url('../web/public/nt_dsp.wasm');
const audio = (name: string) => url(`../../example_audio/${name}.wav`);

function wav(name: string): { sampleRate: number; samples: Float32Array } {
  const b = readFileSync(audio(name));
  let o = 12;
  while (b.toString('latin1', o, o + 4) !== 'data') o += 8 + b.readUInt32LE(o + 4);
  const n = Math.floor(Math.min(b.readUInt32LE(o + 4), b.length - o - 8) / 4);
  // 16-bit stereo: the left channel.
  return { sampleRate: b.readUInt32LE(24), samples: Float32Array.from({ length: n }, (_, i) => b.readInt16LE(o + 8 + i * 4) / 32768) };
}

const DEFAULTS = [440, 70, 1400, -60, 7, 1, 2, 40, 40, 3, 0.03, 3, 2.5, 150, 0, 0, 1, 6, 0, 120, 0, 0, 0, 0, 0, 0, 0];
const defaults = Object.fromEntries(PARAM_KEYS.map((k, i) => [k, DEFAULTS[i]])) as DetectorParams;

/** A calibration made of recordings: noise, the notes of `name` up to `split` s, the rest `softDb` quieter, then the sliding hand. */
function session(name: string, normal: number[], soft: number[], split: number, softDb: number) {
  const module = new WebAssembly.Module(readFileSync(WASM));
  const { sampleRate, samples } = wav(name);
  const gain = 10 ** (softDb / 20);
  const parts = [
    Float32Array.from({ length: 3 * sampleRate }, (_, i) => 0.0003 * Math.sin(i * i)),
    samples.subarray(0, split * sampleRate),
    samples.subarray(split * sampleRate).map((x) => x * gain),
    wav('example-string-noise').samples.subarray(0, 8 * sampleRate),
  ];
  const all = new Float32Array(parts.reduce((a, p) => a + p.length, 0));
  const starts: number[] = [];
  let o = 0;
  for (const p of parts) {
    starts.push(o);
    all.set(p, o);
    o += p.length;
  }
  const run = replayer(module, all, sampleRate);
  const heard = run({ ...defaults, ...sensitive(-70) }).notes;
  /** The known notes, in order, as they were heard live. */
  const picks = (midi: number[], from: number, to: number) => {
    const out: ReplayNote[] = [];
    for (const n of heard) if (n.frame >= from && n.frame < to && out.length < midi.length && octaveOff(n.midi, midi[out.length]) === 0) out.push(n);
    expect(out).toHaveLength(midi.length);
    return out;
  };
  const recording: Recording = {
    sampleRate,
    silence: [0, starts[1]],
    normal: { span: [starts[1], starts[2]], picks: picks(normal, starts[1], starts[2]), skipped: [] },
    soft: { span: [starts[2], starts[3]], picks: picks(soft, starts[2], starts[3]), skipped: [] },
    hand: [starts[3], o],
  };
  // Kept, since every start tries mostly the same settings.
  const done = new Map<string, Replayed>();
  const replay = async (p: DetectorParams) => {
    const key = JSON.stringify(p);
    const out = done.get(key) ?? run(p);
    done.set(key, out);
    return out;
  };
  return { recording, run: replay };
}

const SCALE = [42, 44, 46, 47, 49, 51, 53, 54, 56, 58, 59, 61, 63, 65, 66];
const ready = existsSync(WASM) && ['example-30-notes', 'example-string-noise', 'example-double-pick'].every((n) => existsSync(audio(n)));

describe.skipIf(!ready)('on recordings', () => {
  const thirty = ready ? session('example-30-notes', SCALE, SCALE, 9.2, -20) : null!;

  it.each([
    ['the defaults', {}],
    ['a deaf detector', { onsetDb: 16 }],
    ['one that hears every squeak', { yinThreshold: 0.3, onsetDb: 4 }],
  ])('from %s, hears the notes and little else', async (_, over) => {
    const r = await calibrate(thirty.recording, { ...defaults, ...over }, defaults, thirty.run);
    expect(r.after.heard).toBe(30);
    expect(r.after.extra).toBeLessThanOrEqual(5);
  }, 60_000);

  it('moves a gate that is over the notes, and reads each pick once', async () => {
    const s = session('example-double-pick', [45], [47], 0.6, -6);
    const r = await calibrate(s.recording, { ...defaults, repeatMs: 0, gateDb: -30 }, defaults, s.run);
    expect(r.before.heard).toBe(0);
    expect(r.after).toMatchObject({ heard: 2, double: 0 });
  }, 60_000);
});
