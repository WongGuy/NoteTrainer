import { describe, expect, it } from 'vitest';
import { DEFAULT_AUTO_PAUSE_MS as AUTO_PAUSE_MS, DrillEngine, arrangeNoRepeats, makeBag, minRepeats, QUEUE_LEN, type EngineOptions, type QueueItem } from '../web/src/lib/drill';
import { DEFAULT_BOX, STANDARD_TUNING, cellForMidi } from '../shared/fretboard';
import { chordShape, octaveUp, packShapes, voicing } from '../shared/chordShapes';
import { Ways, waysToPlay } from '../shared/chordWays';
import { chordTry } from '../shared/chordSrs';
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
      mode: 'charts',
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

  it('never repeats when only enharmonic pairs make it tight', () => {
    // pc 1 has 4 of 8 copies; the bag must alternate it, and can't open with it.
    const roots = ['C#', 'Db', 'D', 'E'];
    for (let seed = 1; seed < 200; seed++) {
      const bag = makeBag(roots, pitchClass('E'), seeded(seed));
      expect(repeats(bag.map(pitchClass), pitchClass('E'))).toBe(0);
    }
  });
});

function repeats(seq: number[], prev: number | null): number {
  let r = 0;
  for (let i = 0; i < seq.length; i++) if (seq[i] === (i ? seq[i - 1] : prev)) r++;
  return r;
}

/** Fewest repeats over every order of the copies, by search. */
function bruteMin(counts: Map<number, number>, prev: number | null, memo = new Map<string, number>()): number {
  const id = `${[...counts.values()].join(',')}|${prev}`;
  const seen = memo.get(id);
  if (seen !== undefined) return seen;
  let left = 0;
  for (const n of counts.values()) left += n;
  let best = left === 0 ? 0 : Infinity;
  for (const [k, n] of counts) {
    if (n === 0) continue;
    counts.set(k, n - 1);
    best = Math.min(best, (k === prev ? 1 : 0) + bruteMin(counts, k, memo));
    counts.set(k, n);
  }
  memo.set(id, best);
  return best;
}

describe('arrangeNoRepeats', () => {
  it('knows the fewest repeats any order can have', () => {
    const rng = seeded(7);
    for (let trial = 0; trial < 300; trial++) {
      const keys = 1 + Math.floor(rng() * 4);
      const counts = new Map<number, number>();
      for (let k = 0; k < keys; k++) counts.set(k, Math.floor(rng() * 5));
      const prev = rng() < 0.3 ? null : Math.floor(rng() * (keys + 1));
      expect(minRepeats(counts, prev)).toBe(bruteMin(new Map(counts), prev));
    }
  });

  it('always finishes with the fewest repeats possible, keeping every item', () => {
    const rng = seeded(11);
    for (let trial = 0; trial < 2000; trial++) {
      const keys = 1 + Math.floor(rng() * 6);
      const items: number[] = [];
      for (let k = 0; k < keys; k++) for (let n = Math.floor(rng() * 9); n > 0; n--) items.push(k);
      const prev = rng() < 0.3 ? null : Math.floor(rng() * keys);
      const counts = new Map<number, number>();
      for (const k of items) counts.set(k, (counts.get(k) ?? 0) + 1);
      const out = arrangeNoRepeats(items, (k) => k, prev, rng);
      expect([...out].sort()).toEqual([...items].sort());
      expect(repeats(out, prev)).toBe(minRepeats(counts, prev));
    }
  });

  it('keeps a family apart too, but never at the cost of a repeated key', () => {
    const rng = seeded(5);
    const family = (k: number) => Math.floor(k / 3);
    for (let trial = 0; trial < 2000; trial++) {
      const items: number[] = [];
      for (let k = 0; k < 9; k++) for (let n = Math.floor(rng() * 6); n > 0; n--) items.push(k);
      const prev = rng() < 0.3 ? null : Math.floor(rng() * 9);
      const count = (list: number[]) => list.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<number, number>());
      const out = arrangeNoRepeats(items, (k) => k, prev, rng, family);
      expect([...out].sort()).toEqual([...items].sort());
      const fewest = minRepeats(count(items), prev);
      expect(repeats(out, prev)).toBe(fewest);
      const families = minRepeats(count(items.map(family)), prev === null ? null : family(prev));
      if (fewest === 0 && families === 0) expect(repeats(out.map(family), prev === null ? null : family(prev))).toBe(0);
    }
  });

  it('keeps each spelling with its pitch', () => {
    const out = arrangeNoRepeats(['C#', 'Db', 'C#', 'D', 'D', 'E'], pitchClass, null, seeded(3));
    expect([...out].sort()).toEqual(['C#', 'C#', 'D', 'D', 'Db', 'E']);
    expect(repeats(out.map(pitchClass), null)).toBe(0);
  });
});

describe('DrillEngine', () => {
  it('times each answer from the previous correct pick', () => {
    const { e, attempts, segments } = engine(['C', 'E', 'G'], ['1', '3', '5']);
    e.start(1000);
    expect(e.queue).toHaveLength(QUEUE_LEN);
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
    expect(e.queue.map((q) => q.tones)).toEqual(Array(QUEUE_LEN).fill(['1', '3', '5']));
    expect(e.drill.order).toBe('ascending');
  });

  it('asks tones descending', () => {
    const { e } = engine(['C', 'D'], ['1', '3', '5'], 1, 'descending');
    expect(e.queue.map((q) => q.tones)).toEqual(Array(QUEUE_LEN).fill(['5', '3', '1']));
    expect(e.current.interval).toBe('5');
  });

  it('shuffles tones per root in random order', () => {
    const tones = ['1', 'b3', '5', 'b7'];
    const { e } = engine(['C', 'D', 'E'], tones, 3, 'random');
    for (let i = 0; i < 20; i++) e.queue.push((e as unknown as { nextItem(): QueueItem }).nextItem());
    for (const q of e.queue) expect([...q.tones].sort()).toEqual([...tones].sort());
    expect(new Set(e.queue.map((q) => q.tones.join(' '))).size).toBeGreaterThan(1);
  });

  it('auto-pauses after 30 s by default', () => {
    expect(AUTO_PAUSE_MS).toBe(30_000);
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
    // Picks and notes neither resume nor count while paused.
    e.onPick(8000);
    expect(e.onNote(m(e.current.pc), 8000, 8030).kind).toBe('ignored');
    expect(e.paused).toBe(true);
    e.resume(9000);
    expect(e.paused).toBe(false);
    // A note picked before resuming does not count...
    expect(e.onNote(m(e.current.pc), 8970, 9010).kind).toBe('ignored');
    // ...nor does a second reading of it (e.g. an octave flip) a moment later.
    expect(e.onNote(m(e.current.pc) + 12, 9030, 9060).kind).toBe('ignored');
    expect(e.onNote(m(e.current.pc), 9600, 9620).kind).toBe('correct');
    expect(attempts[0]).toMatchObject({ responseMs: 600, interrupted: true, autoPaused: true });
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

  it('stamps records with their mode and the pitch played', () => {
    const { e, attempts, segments } = engine(['C', 'D'], ['1']);
    e.start(0);
    const played = m(e.current.pc) - 12;
    e.onNote(played, 100, 100);
    expect(attempts[0]).toMatchObject({ mode: 'charts', midi: played });
    expect(attempts[0].string).toBeUndefined();
    expect(segments[0].mode).toBe('charts');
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
    expect(e.queue.map((q) => q.root)).toEqual(Array.from({ length: QUEUE_LEN }, (_, i) => ['D', 'D', 'C'][i % 3]));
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

it('takes an item drawn for it, with its square, and the bag when none is', () => {
  const square = { string: 4, fret: 8, midi: 58 };
  let draws = 0;
  const { e } = engine(['C', 'D'], ['1'], 1, undefined, {
    drawItem: () => (draws++ % 2 ? null : { root: 'Bb', tones: ['1'], square }),
    makeBag: () => ['C', 'D'],
  });
  expect(e.queue.map((q) => q.root)).toEqual(['Bb', 'C', 'Bb', 'D', 'Bb', 'C', 'Bb']);
  expect(e.queue.map((q) => q.id)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  expect(e.current.square).toEqual(square);
});

it('stamps each record with the mode it was played in', () => {
  const { e, attempts, segments } = engine(['C'], ['1'], 1, undefined, { mode: 'intervals' });
  e.start(0);
  e.onNote(60, 500, 500);
  e.setMode('intervals-learn');
  e.onNote(60, 1000, 1000);
  expect(attempts.map((a) => a.mode)).toEqual(['intervals', 'intervals-learn']);
  expect(segments.map((s) => s.mode)).toEqual(['intervals', 'intervals-learn']);
  expect(attempts[1].segmentId).toBe(segments[1].id);
});

describe('lead note', () => {
  /** Root C4 (60) first, then its 3 (E4). */
  const lead = () => engine(['C'], ['3'], 1, undefined, { lead: () => 60 });

  it('must be played before the answer, and is not counted', () => {
    const { e, attempts } = lead();
    e.start(0);
    expect(e.onNote(64, 500, 500)).toMatchObject({ kind: 'lead', ok: false, midi: 64 }); // the answer, too soon
    expect(e.onNote(72, 900, 900)).toMatchObject({ kind: 'lead', ok: false }); // the root, wrong octave
    expect(e.leadPlayed).toBe(false);
    expect(e.onNote(60, 2000, 2000)).toMatchObject({ kind: 'lead', ok: true });
    expect(e.leadPlayed).toBe(true);
    expect(e.session).toMatchObject({ correct: 0, wrong: 0 });
    expect(e.missed).toBe(false);
    expect(e.onNote(62, 2400, 2400).kind).toBe('wrong');
    expect(e.missed).toBe(true);
    expect(e.onNote(64, 2700, 2700).kind).toBe('correct');
    // Timed from the lead; only misses after it are kept.
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({ responseMs: 700, wrong: [62], interrupted: false });
    // The next answer needs its own lead.
    expect(e.leadPlayed).toBe(false);
    expect(e.missed).toBe(false);
    expect(e.onNote(64, 3000, 3000).kind).toBe('lead');
  });

  it('a pause before it leaves the answer whole; one after it does not, and it stays played', () => {
    const { e, attempts } = lead();
    e.start(0);
    e.pause(100);
    e.resume(5000);
    e.onNote(60, 5500, 5500);
    e.onNote(64, 6000, 6000);
    expect(attempts[0]).toMatchObject({ responseMs: 500, interrupted: false });
    e.onNote(60, 6500, 6500);
    e.pause(6600);
    e.resume(9000);
    expect(e.leadPlayed).toBe(true);
    e.onNote(64, 9400, 9400);
    expect(attempts[1]).toMatchObject({ responseMs: 400, interrupted: true });
  });
});

describe('chords played any way', () => {
  /** A chart's C7, then F7, then C7 and so on, as they come up at 0 ms. */
  function anyWay(names: [string, string][] = [['C', '7'], ['F', '7']]) {
    let i = 0;
    const got = engine(['C'], ['1'], 1, undefined, {
      mode: 'charts',
      help: { wrong: 2, ms: 10_000 },
      drawItem: () => {
        const [root, quality] = names[i++ % names.length];
        return { root, tones: ['1'], chord: { quality, bar: i, index: 0 }, ways: waysToPlay({ root, quality }, STANDARD_TUNING) };
      },
    });
    got.e.start(0);
    let t = 0;
    /** Notes half a second apart; what became of each. */
    const play = (...midis: number[]) => midis.map((m) => e.onNote(m, (t += 500), t).kind);
    const { e } = got;
    return { ...got, play, wait: (ms: number) => (t += ms) };
  }
  // x 3 5 3 5 x, 8 x 8 9 8 x (or x 3 x 3 5 3, the same notes), and x x 10 12 11 12.
  const LOW = [48, 55, 58, 64];
  const MIDDLE = [48, 58, 64, 67];
  const HIGH = [60, 67, 70, 76];

  it('takes any shape anywhere, in any order, and says which', () => {
    for (const [notes, shape] of [[LOW, 'basic 7 x-3-5-3-5-x'], [MIDDLE, 'basic 7 x-3-x-3-5-3'], [HIGH, 'basic 7 x-x-10-12-11-12']] as const) {
      const { e, attempts, play } = anyWay();
      expect(play(...[...notes].reverse())).toEqual(['part', 'part', 'part', 'correct']);
      expect(attempts[0]).toMatchObject({ mode: 'charts', root: 'C', interval: '1', shape, shown: false, wrong: [] });
      expect(attempts[0].picks).toHaveLength(4);
      expect(e.queue[0].root).toBe('F');
      expect(e.lastWay!.shape.id).toBe(shape);
    }
  });

  it('shows the likeliest shape with the notes so far, near the last one played', () => {
    const { e, play } = anyWay();
    play(67, 58);
    const v = e.queue[0].voicing!;
    expect([58, 67].every((m) => v.notes.some((n) => n.midi === m))).toBe(true);
    expect(e.picks.map(([s]) => v.notes.find((n) => n.string === s)!.midi)).toEqual([67, 58]);
    const high = anyWay();
    high.play(...HIGH);
    const frets = high.e.queue[0].voicing!.notes.map((n) => n.fret);
    expect(Math.min(...frets)).toBeGreaterThanOrEqual(7);
  });

  it('counts a note that is in no shape with the others as a mistake, and lets a repeat go by', () => {
    const { e, attempts, play } = anyWay();
    expect(play(48, 49, 48, 55)).toEqual(['part', 'wrong', 'ignored', 'part']);
    expect(e.shown).toBe(false);
    // The same two over again, and one of them twice.
    expect(play(48, 55, 55, 48)).toEqual(['ignored', 'ignored', 'ignored', 'ignored']);
    expect(play(58, 64)).toEqual(['part', 'correct']);
    expect(attempts[0]).toMatchObject({ shape: 'basic 7 x-3-5-3-5-x', wrong: [49] });
    expect(e.session).toEqual({ correct: 4, wrong: 1 });
  });

  it('takes a repeat as the start of another shape, unless it is the last note picked twice', () => {
    const { attempts, play } = anyWay();
    expect(play(48, 55, 48, 67, 58, 64)).toEqual(['part', 'part', 'ignored', 'part', 'part', 'correct']);
    expect(attempts[0]).toMatchObject({ shape: 'basic 7 x-3-x-3-5-3', wrong: [] });
    expect(anyWay().play(48, 55, 48, 48, 67)).toEqual(['part', 'part', 'ignored', 'ignored', 'part']);
    expect(anyWay().play(55, 48, 48, 67)).toEqual(['part', 'part', 'ignored', 'wrong']);
  });

  it('follows a player who starts over with another shape, at one mistake', () => {
    const { e, attempts, play } = anyWay();
    expect(play(48, 55, ...HIGH)).toEqual(['part', 'part', 'wrong', 'part', 'part', 'correct']);
    expect(attempts[0]).toMatchObject({ shape: 'basic 7 x-x-10-12-11-12', wrong: [60] });
    expect(e.session.wrong).toBe(1);
  });

  it('gives the rest of a larger shape to the chord it belongs to', () => {
    const { attempts, play, wait } = anyWay();
    // 8 x 8 9 is a whole C7: the G after it is still of that one, and so not of the F7's.
    expect(play(48, 58, 64)).toEqual(['part', 'part', 'correct']);
    expect(play(67)).toEqual(['ignored']);
    // x 8 7 8 x x
    expect(play(53, 57, 63)).toEqual(['part', 'part', 'correct']);
    expect(attempts[1]).toMatchObject({ root: 'F', wrong: [], shape: 'shell 7 x-3-2-3-x-x', responseMs: 1500 });
    // Much later it is the next chord's own.
    wait(5000);
    expect(play(48)).toEqual(['part']);
  });

  it('counts a note given to the chord before once the next one turns out to need it', () => {
    const { attempts, play } = anyWay([['C', '7'], ['C', '']]);
    play(48, 58, 64);
    // C as x x x 9 8 8, its G first.
    expect(play(67, 64, 72)).toEqual(['ignored', 'part', 'correct']);
    expect(attempts[1].picks).toHaveLength(3);
  });

  it('takes a strum of any of them, and nothing that is none', () => {
    const { e, attempts } = anyWay();
    expect(e.onStrum(null, 1000, 1200, [1, 2, 3]).kind).toBe('ignored');
    expect(e.onStrum(null, 1000, 1200, HIGH)).toMatchObject({ kind: 'strum', notes: HIGH.map((midi) => ({ midi })) });
    expect(attempts[0]).toMatchObject({ shape: 'basic 7 x-x-10-12-11-12', responseMs: 1000 });
    // The chord before, heard late.
    expect(e.onStrum(null, 1100, 1300, HIGH).kind).toBe('ignored');
    expect(e.onStrum(61, 5000, 5200).kind).toBe('wrong');
  });

  it('saves a root the drills do not have under the one they do', () => {
    const { attempts, play } = anyWay([['Cb', 'maj7'], ['Gb', '7']]);
    play(47, 54, 58, 63);
    expect(attempts[0]).toMatchObject({ root: 'B', targetPc: 11 });
  });
});

describe('chords', () => {
  const shapes = packShapes('basic').slice(0, 4);
  /** Four chords, C at the 8th fret or so, and then no more. */
  function chords() {
    const left = shapes.map((shape) => voicing(shape, 'C', 8, STANDARD_TUNING));
    const all = [...left];
    const got = engine(['C'], ['1'], 1, undefined, {
      mode: 'chord-shapes',
      queueLen: 3,
      help: { wrong: 2, ms: 10_000 },
      drawItem: () => {
        const v = left.shift();
        return v ? { root: v.root, tones: ['1'], voicing: v } : 'end';
      },
    });
    got.e.start(0);
    return { ...got, all };
  }

  it('takes the notes in any order as one answer', () => {
    const { e, attempts, segments, all } = chords();
    const [a, b, c, d] = all[0].notes;
    expect(e.queue).toHaveLength(3);
    expect(e.onNote(c.midi, 500, 540)).toMatchObject({ kind: 'part', note: { ms: 500, interrupted: false } });
    expect(e.onNote(a.midi + 0.2, 900, 940)).toMatchObject({ kind: 'part', note: { ms: 400 } });
    expect(attempts).toHaveLength(0);
    e.onNote(d.midi, 1200, 1240);
    const out = e.onNote(b.midi, 1600, 1640);
    expect(out).toMatchObject({ kind: 'correct', note: { ms: 400 } });
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({
      mode: 'chord-shapes', root: 'C', interval: '1', responseMs: 1600, wrong: [], shape: shapes[0].id, shown: false,
      string: shapes[0].rootString, fret: 8, picks: [[c.string, 500], [a.string, 900], [d.string, 1200], [b.string, 1600]],
    });
    expect(segments).toHaveLength(1);
    expect(e.session).toEqual({ correct: 4, wrong: 0 });
    expect(chordTry(attempts[0])).toMatchObject({ shape: shapes[0].id, ms: 1600, wrong: 0, shown: false });
    // The next one is timed from here, with nothing carried over.
    expect([e.picks, e.shown, e.missed]).toEqual([[], false, false]);
    expect(e.onNote(all[1].notes[0].midi, 2000, 2040)).toMatchObject({ kind: 'part', note: { ms: 400 } });
  });

  it('lets a repeat go by, counts another octave and a stranger as mistakes, and shows the chord after the second', () => {
    const { e, attempts, all } = chords();
    const [first, ...rest] = all[0].notes;
    e.onNote(first.midi, 100, 100);
    for (const t of [200, 210, 220]) expect(e.onNote(first.midi, t, t).kind).toBe('ignored');
    expect([e.session, e.picks.length, e.shown]).toEqual([{ correct: 1, wrong: 0 }, 1, false]);
    expect(e.onNote(first.midi + 12, 300, 300)).toMatchObject({ kind: 'wrong', midi: first.midi + 12 });
    expect(e.shown).toBe(false);
    const stranger = Math.max(...all[0].notes.map((n) => n.midi)) + 1;
    expect(e.onNote(stranger, 350, 350).kind).toBe('wrong');
    expect(e.shown).toBe(true);
    // The next right note is timed from the one before it, not from the repeat.
    expect(e.onNote(rest[0].midi, 400, 400)).toMatchObject({ kind: 'part', note: { ms: 300 } });
    rest.slice(1).forEach((n, i) => e.onNote(n.midi, 401 + i, 401 + i));
    expect(attempts[0]).toMatchObject({ wrong: [first.midi + 12, stranger], shown: true });
    expect(e.shown).toBe(false);
  });

  it('takes a strum as every note still to come', () => {
    const { e, attempts, all } = chords();
    expect(e.onStrum(null, 1200, 1350)).toMatchObject({ kind: 'strum', voicing: all[0], notes: all[0].notes.map((n) => ({ midi: n.midi, ms: 1200 / all[0].notes.length })) });
    expect(e.session.correct).toBe(all[0].notes.length);
    expect(attempts[0]).toMatchObject({ responseMs: 1200, wrong: [], picks: all[0].notes.map((n) => [n.string, 1200]) });
    expect(chordTry(attempts[0])!.strummed).toBe(true);
    // One note first, and then all of them.
    const second = all[1].notes;
    e.onNote(second[0].midi, 2200, 2250);
    expect(e.onStrum(null, 3200, 3350)).toMatchObject({ kind: 'strum', notes: second.slice(1).map((n) => ({ midi: n.midi })) });
    expect(attempts[1].picks).toEqual([[second[0].string, 1000], ...second.slice(1).map((n) => [n.string, 2000])]);
    expect(chordTry(attempts[1])!.strummed).toBe(false);
  });

  it('counts a strum with a wrong note in it as one mistake', () => {
    const { e, all } = chords();
    const wrong = all[0].notes[1].midi + 1;
    expect(e.onStrum(wrong, 500, 650)).toMatchObject({ kind: 'wrong', midi: wrong });
    expect([e.session.wrong, e.shown]).toEqual([1, false]);
    e.onStrum(wrong, 1500, 1650);
    expect(e.shown).toBe(true);
    e.pause(2000);
    expect(e.onStrum(null, 2100, 2250).kind).toBe('ignored');
  });

  it('lets notes heard well below the chord go by', () => {
    const { e, all } = chords();
    const low = Math.min(...all[0].notes.map((n) => n.midi));
    expect(e.onNote(low - 12, 100, 100).kind).toBe('ignored');
    expect(e.onNote(low - 3, 200, 200).kind).toBe('ignored');
    expect(e.session.wrong).toBe(0);
    expect(e.onNote(low - 1, 300, 300).kind).toBe('wrong');
  });

  it('shows the chord after a while without a right note, pauses left out', () => {
    const { e, all } = chords();
    e.autoPauseMs = null;
    e.tick(9_000);
    e.onNote(all[0].notes[0].midi, 9_500, 9_500);
    e.tick(19_000);
    expect(e.shown).toBe(false);
    e.pause(19_000);
    e.tick(60_000);
    e.resume(60_000);
    e.tick(60_400);
    expect(e.shown).toBe(false);
    e.tick(60_600);
    expect(e.shown).toBe(true);
    // The pause also takes the time out of this answer, and only this one.
    const [, b, ...rest] = all[0].notes;
    expect(e.onNote(b.midi, 61_000, 61_000)).toMatchObject({ kind: 'part', note: { interrupted: true } });
    expect(e.onNote(rest[0].midi, 61_500, 61_500)).toMatchObject({ kind: 'part', note: { interrupted: false, ms: 500 } });
    expect(e.onNote(rest[1].midi, 62_000, 62_000)).toMatchObject({ kind: 'correct', attempt: { interrupted: true, shown: true } });
    e.onNote(all[1].notes[0].midi, 62_500, 62_500);
    e.tick(63_000);
    expect(e.shown).toBe(false);
  });

  describe('in two places', () => {
    /** C7 as x 3 5 3 5 x, or 12 frets up: 48 55 58 64, or 60 67 70 76. */
    function twoPlaces(id = 'basic 7 x-3-5-3-5-x') {
      const low = voicing(chordShape(id)!, 'C', 3, STANDARD_TUNING);
      const up = octaveUp(low, STANDARD_TUNING)!;
      const got = engine(['C'], ['1'], 1, undefined, {
        mode: 'chord-shapes',
        queueLen: 2,
        help: { wrong: 2, ms: 10_000 },
        drawItem: () => ({ root: 'C', tones: ['1'], voicing: low, places: new Ways([low, up]) }),
      });
      got.e.start(0);
      let t = 0;
      const play = (...midis: number[]) => midis.map((m) => got.e.onNote(m, (t += 500), t).kind);
      return { ...got, play, low: low.notes.map((n) => n.midi), up: up.notes.map((n) => n.midi) };
    }

    it('takes the whole shape in either, and says which', () => {
      const { attempts, play, low, up } = twoPlaces();
      expect([low, up]).toEqual([[48, 55, 58, 64], [60, 67, 70, 76]]);
      expect(play(...up)).toEqual(['part', 'part', 'part', 'correct']);
      expect(play(...[...low].reverse())).toEqual(['part', 'part', 'part', 'correct']);
      expect(attempts).toMatchObject([{ fret: 15, wrong: [], shown: false }, { fret: 3, wrong: [], shown: false }]);
      expect(attempts.map((a) => a.picks!.length)).toEqual([4, 4]);
    });

    it('does not mix them: a slip into the other is a mistake, and the chord goes on', () => {
      const { attempts, play } = twoPlaces();
      expect(play(48, 67, 55, 70, 58, 64)).toEqual(['part', 'wrong', 'part', 'wrong', 'part', 'correct']);
      expect(attempts[0]).toMatchObject({ fret: 3, wrong: [67, 70] });
    });

    it('moves with the player after two notes of the other, at one mistake', () => {
      const { e, attempts, play } = twoPlaces();
      expect(play(48, 55, 60, 67, 70, 76)).toEqual(['part', 'part', 'wrong', 'part', 'part', 'correct']);
      expect(attempts[0]).toMatchObject({ fret: 15, wrong: [60], shown: false });
      // Down again: notes well below the chord are no mistake, but they say where the player is.
      expect(play(60, 48, 55, 58)).toEqual(['part', 'ignored', 'part', 'part']);
      expect(e.queue[0].voicing!.rootFret).toBe(3);
      expect(play(64)).toEqual(['correct']);
      expect(attempts[1]).toMatchObject({ fret: 3, wrong: [] });
    });

    it('moves there after other mistakes too', () => {
      const { e, attempts, play } = twoPlaces();
      expect(play(48, 49, 50)).toEqual(['part', 'wrong', 'wrong']);
      expect(e.shown).toBe(true);
      expect(play(60, 67, 70, 76)).toEqual(['wrong', 'part', 'part', 'correct']);
      expect(attempts[0]).toMatchObject({ fret: 15, shown: true });
    });

    it('keeps a note that both have when the next says it is the other', () => {
      // Its roots are an octave apart.
      const { attempts, play, low, up } = twoPlaces('basic 7 x-3-2-3-1-x');
      const both = low.find((m) => up.includes(m))!;
      const rest = up.filter((m) => m !== both);
      expect(play(both, ...rest)).toEqual(['part', ...rest.slice(1).map(() => 'part'), 'correct']);
      expect(attempts[0]).toMatchObject({ wrong: [] });
      const others = low.filter((m) => m !== both);
      expect(play(both, ...others)).toEqual(['part', ...others.slice(1).map(() => 'part'), 'correct']);
    });

    it('takes a strum of either, after notes of it or of the other, and of nothing else', () => {
      const { e, attempts, play, low, up } = twoPlaces();
      expect(e.onStrum(null, 100, 100, [1, 2, 3]).kind).toBe('ignored');
      expect(e.onStrum(null, 200, 200, up)).toMatchObject({ kind: 'strum', notes: up.map((midi) => ({ midi })) });
      expect(play(48)).toEqual(['part']);
      expect(e.onStrum(null, 900, 900, up)).toMatchObject({ kind: 'strum', notes: up.map((midi) => ({ midi })) });
      expect(play(55)).toEqual(['part']);
      expect(e.onStrum(null, 1500, 1500, low)).toMatchObject({ kind: 'strum', notes: [48, 58, 64].map((midi) => ({ midi })) });
      expect(attempts.map((a) => a.fret)).toEqual([15, 15, 3]);
      expect(e.onStrum(61, 3000, 3000).kind).toBe('wrong');
    });
  });

  it('runs out when there are no more', () => {
    const { e, attempts, all } = chords();
    let t = 0;
    for (const v of all) for (const n of v.notes) e.onNote(n.midi, (t += 300), t);
    expect(attempts.map((a) => a.shape)).toEqual(shapes.map((s) => s.id));
    expect(e.queue).toEqual([]);
  });
});
