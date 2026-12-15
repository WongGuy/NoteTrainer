import { describe, expect, it } from 'vitest';
import { DEFAULT_AUTO_PAUSE_MS as AUTO_PAUSE_MS, DrillEngine, makeBag, type EngineOptions } from '../web/src/lib/drill';
import { DEFAULT_BOX, cellForMidi } from '../shared/fretboard';
import { mod12 } from '../shared/theory';
import { pitchClass, targetPc } from '../shared/theory';
import type { AttemptRecord, SegmentRecord, ToneOrder } from '../shared/types';

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

let ids = 0;
function engine(roots: string[], intervals: string[], seed = 1, order?: ToneOrder, extra: Partial<EngineOptions> = {}) {
  const attempts: AttemptRecord[] = [];
  const segments: SegmentRecord[] = [];
  const e = new DrillEngine(
    { roots, intervals, order },
    {
      source: 'browser',
      rng: seeded(seed),
      toWall: (ms) => 1_700_000_000_000 + ms,
      newId: () => `id-${String(++ids).padStart(6, '0')}`,
      onAttempt: (a) => attempts.push(a),
      onSegment: (s) => segments.push(s),
      ...extra,
    },
  );
  return { e, attempts, segments };
}

/** MIDI number in octave 4 for a pitch class. */
const m = (pc: number) => 60 + pc;

describe('makeBag', () => {
  it('holds each root twice with no back-to-back repeats', () => {
    const roots = ['C', 'C#', 'Db', 'D', 'E', 'F#', 'Gb'];
    for (let seed = 1; seed < 50; seed++) {
      const bag = makeBag(roots, pitchClass('C'), seeded(seed));
      expect([...bag].sort()).toEqual([...roots, ...roots].sort());
      expect(pitchClass(bag[0])).not.toBe(pitchClass('C'));
      for (let i = 1; i < bag.length; i++) expect(pitchClass(bag[i])).not.toBe(pitchClass(bag[i - 1]));
    }
  });

  it('allows a single root', () => {
    expect(makeBag(['A'], 9, seeded(1))).toEqual(['A', 'A']);
  });
});

describe('DrillEngine', () => {
  it('times each answer from the previous correct pick', () => {
    const { e, attempts, segments } = engine(['C', 'E', 'G'], ['1', '3', '5']);
    e.start(1000);
    expect(e.queue).toHaveLength(4);
    const t1 = e.current;
    expect(t1.interval).toBe('1');
    expect(e.onNote(m(t1.pc), 1800, 1820).kind).toBe('correct');
    const t2 = e.current;
    expect(t2.root).toBe(t1.root);
    expect(t2.interval).toBe('3');
    expect(e.onNote(m(t2.pc) + 12, 2300, 2330).kind).toBe('correct'); // any octave counts
    expect(attempts.map((a) => a.responseMs)).toEqual([800, 500]);
    expect(attempts[1].targetPc).toBe(targetPc(t1.root, '3'));
    expect(segments).toHaveLength(1);
    expect(attempts[0].segmentId).toBe(segments[0].id);
  });

  it('accepts notes played ahead of the screen, in order', () => {
    const { e, attempts } = engine(['C', 'D', 'E', 'F'], ['1']);
    e.start(0);
    const plan = e.queue.slice(0, 3).map((q) => pitchClass(q.root));
    // Three picks 200 ms apart, all delivered at once later.
    plan.forEach((pc, i) => expect(e.onNote(m(pc), 100 + i * 200, 900).kind).toBe('correct'));
    expect(attempts.map((a) => a.responseMs)).toEqual([100, 200, 200]);
  });

  it('records wrong notes on the attempt without restarting the root', () => {
    const { e, attempts } = engine(['C', 'D'], ['1', '5']);
    e.start(0);
    const root = e.current.root;
    e.onNote(m(e.current.pc), 100, 100);
    const wrongPc = (e.current.pc + 1) % 12;
    expect(e.onNote(m(wrongPc), 200, 200)).toMatchObject({ kind: 'wrong', midi: m(wrongPc) });
    expect(e.current.root).toBe(root);
    expect(e.current.interval).toBe('5');
    e.onNote(m(e.current.pc), 400, 400);
    expect(attempts[1].wrong).toEqual([m(wrongPc)]);
    expect(e.session).toMatchObject({ correct: 2, wrong: 1 });
  });

  it('asks tones ascending by default', () => {
    const { e } = engine(['C', 'D'], ['5', '1', '3']);
    expect(e.queue.map((q) => q.tones)).toEqual(Array(4).fill(['1', '3', '5']));
    expect(e.drill.order).toBe('ascending');
  });

  it('asks tones descending', () => {
    const { e } = engine(['C', 'D'], ['1', '3', '5'], 1, 'descending');
    expect(e.queue.map((q) => q.tones)).toEqual(Array(4).fill(['5', '3', '1']));
    expect(e.current.interval).toBe('5');
  });

  it('shuffles tones per root in random order', () => {
    const tones = ['1', 'b3', '5', 'b7'];
    const { e } = engine(['C', 'D', 'E'], tones, 3, 'random');
    for (let i = 0; i < 20; i++) e.queue.push((e as unknown as { nextItem(): { root: string; tones: string[] } }).nextItem());
    for (const q of e.queue) expect([...q.tones].sort()).toEqual([...tones].sort());
    expect(new Set(e.queue.map((q) => q.tones.join(' '))).size).toBeGreaterThan(1);
  });

  it('auto-pauses after 10 s by default', () => {
    expect(AUTO_PAUSE_MS).toBe(10_000);
  });

  it('auto-pauses after the set time without a note, marking the attempt', () => {
    const { e, attempts } = engine(['C', 'D'], ['1']);
    e.autoPauseMs = 5000;
    e.start(0);
    e.tick(4999);
    expect(e.paused).toBe(false);
    e.tick(5000);
    expect(e.paused).toBe(true);
    expect(e.autoPausedNow).toBe(true);
    // A pick resumes, and its own note does not count.
    expect(e.onPick(9000, 9010)).toBe(true);
    expect(e.paused).toBe(false);
    expect(e.onNote(m(e.current.pc), 9000, 9030).kind).toBe('ignored');
    // ...nor does a second reading of it (e.g. an octave flip) a moment later.
    expect(e.onNote(m(e.current.pc) + 12, 9030, 9060).kind).toBe('ignored');
    expect(e.onNote(m(e.current.pc), 9600, 9620).kind).toBe('correct');
    expect(attempts[0]).toMatchObject({ responseMs: 600, interrupted: true, autoPaused: true });
    expect(e.session.times).toEqual([]);
    // The next attempt is clean.
    e.onNote(m(e.current.pc), 10000, 10010);
    expect(attempts[1]).toMatchObject({ responseMs: 400, interrupted: false, autoPaused: false });
  });

  it('wrong notes keep the auto-pause away', () => {
    const { e } = engine(['C', 'D'], ['1']);
    e.start(0);
    const wrong = m((e.current.pc + 1) % 12);
    e.onNote(wrong, 4000, 4000);
    e.tick(4000 + AUTO_PAUSE_MS - 1);
    expect(e.paused).toBe(false);
    e.tick(4000 + AUTO_PAUSE_MS);
    expect(e.paused).toBe(true);
  });

  it('never auto-pauses when turned off', () => {
    const { e } = engine(['C', 'D'], ['1']);
    e.autoPauseMs = null;
    e.start(0);
    e.tick(10 * 60_000);
    expect(e.paused).toBe(false);
  });

  it('manual pause marks the attempt but not as a timeout', () => {
    const { e, attempts } = engine(['C', 'D'], ['1']);
    e.start(0);
    e.pause(1000);
    e.resume(3000);
    e.onNote(m(e.current.pc), 3500, 3500);
    expect(attempts[0]).toMatchObject({ responseMs: 500, interrupted: true, autoPaused: false });
  });

  it('changing the drill starts a new segment', () => {
    const { e, attempts, segments } = engine(['C', 'D'], ['1']);
    e.start(0);
    e.onNote(m(e.current.pc), 100, 100);
    e.setConfig({ roots: ['E', 'F'], intervals: ['3', '1'] }, 200);
    expect(e.queue[0].tones).toEqual(['1', '3']); // fixed order
    e.onNote(m(e.current.pc), 700, 700);
    expect(segments).toHaveLength(2);
    expect(segments[1].drill).toEqual({ roots: ['E', 'F'], intervals: ['1', '3'], order: 'ascending' });
    expect(attempts[1].segmentId).toBe(segments[1].id);
    expect(attempts[1].responseMs).toBe(500);
  });

  it('stamps chord-tone records with their mode and the pitch played', () => {
    const { e, attempts, segments } = engine(['C', 'D'], ['1']);
    e.start(0);
    const played = m(e.current.pc) - 12;
    e.onNote(played, 100, 100);
    expect(attempts[0]).toMatchObject({ mode: 'chords', midi: played });
    expect(attempts[0].string).toBeUndefined();
    expect(segments[0].mode).toBe('chords');
  });

  it('counts unpaused time for timed rounds', () => {
    const { e } = engine(['C', 'D'], ['1']);
    e.start(1000);
    expect(e.activeMs(1500)).toBe(500);
    e.pause(3000);
    expect(e.activeMs(9000)).toBe(2000);
    e.resume(10_000);
    expect(e.activeMs(10_250)).toBe(2250);
    e.start(20_000); // a new round starts the clock over
    expect(e.activeMs(20_100)).toBe(100);
  });
});

describe('DrillEngine with fretboard rules', () => {
  const box = DEFAULT_BOX; // frets 5-8, all strings
  const judge: EngineOptions['judge'] = (midi, target) => {
    if (mod12(midi) !== target.pc) return null;
    const c = cellForMidi(box, midi);
    return c ? { string: c.string, fret: c.fret } : null;
  };

  it('uses the bag it is given, repeats included', () => {
    const { e } = engine(['C', 'D'], ['1'], 1, undefined, { makeBag: () => ['D', 'D', 'C'] });
    expect(e.queue.map((q) => q.root)).toEqual(['D', 'D', 'C', 'D']);
  });

  it('records the square played, and refuses the right note outside the box', () => {
    const { e, attempts, segments } = engine(['A'], ['1'], 1, undefined, {
      mode: 'fretboard',
      judge,
      segmentInfo: () => ({ box }),
    });
    e.start(0);
    // A2 is the low E string's 5th fret; A4 (81) is not in frets 5-8.
    const out = e.onNote(81, 300, 300);
    expect(out).toMatchObject({ kind: 'wrong', midi: 81 });
    expect(e.onNote(45, 900, 900).kind).toBe('correct');
    expect(attempts[0]).toMatchObject({ mode: 'fretboard', midi: 45, string: 6, fret: 5, wrong: [81], responseMs: 900 });
    expect(segments[0]).toMatchObject({ mode: 'fretboard', box });
  });
});
