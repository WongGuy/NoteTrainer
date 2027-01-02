import { describe, expect, it } from 'vitest';
import { AROUND_ROOT, CHORD_PACKS, PACK_CHORDS, SHAPE_FRETS, shapeFrets, chordName, chordShape, drawVoicing, octaveUp, packShapes, type ChordShape } from '../shared/chordShapes';
import { ChordDeck, ChordQueue, SRS, chordDeck, chordStats, chordTry, type ChordTry } from '../shared/chordSrs';
import { MIX_SHAPES, TREE, TREE_SHAPES, treeChord } from '../shared/chordTree';
import { FRET_COUNT, STANDARD_TUNING, cellKey } from '../shared/fretboard';
import { ROOT_FRETS } from '../shared/intervals';
import { ROOTS, interval, mod12, pitchClass } from '../shared/theory';
import { DEFAULT_CHORDS, currentChords, isChordsConfig, roundLimit, type AttemptRecord, type ChordsConfig } from '../shared/types';
import { stored } from './db';

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const all = CHORD_PACKS.flatMap(packShapes);
const FRETS = { by: 'fret', frets: ROOT_FRETS } as const;
const at = (s: ChordShape, fret: number) => drawVoicing(s, { by: 'fret', frets: [fret] }, STANDARD_TUNING);

describe('chord shapes', () => {
  it('has its packs, each shape once', () => {
    expect(CHORD_PACKS.map((p) => packShapes(p).length)).toEqual([25, 24, 67, 33]);
    expect(new Set(all.map((s) => s.id)).size).toBe(all.length);
    for (const p of CHORD_PACKS) {
      // Two shapes with the same frets are only both there when the notes in them do different jobs.
      const sounds = packShapes(p).map((s) => `${s.rootString} ${s.notes.map((n) => `${n.string}:${n.at}:${n.label}`).join(' ')}`);
      expect(new Set(sounds).size, p).toBe(sounds.length);
    }
  });

  it.each(all.map((s) => [s.id, s] as const))('%s: every note is the interval it says, at a pitch of its own', (_, s) => {
    const v = at(s, 5);
    expect(v.notes.map((n) => mod12(n.midi - pitchClass(v.root)))).toEqual(s.notes.map((n) => mod12(interval(n.label).semitones)));
    expect(new Set(v.notes.map((n) => n.midi)).size).toBe(s.notes.length);
    expect(new Set(s.notes.map((n) => n.string)).size).toBe(s.notes.length);
  });

  it.each(all.map((s) => [s.id, s] as const))('%s: a hand can hold it as fingered', (_, s) => {
    const fingers = s.notes.map((n) => ({ ...n, finger: n.finger === 'T' ? 0 : Number(n.finger) }));
    for (const a of fingers) {
      expect(a.finger).toBeGreaterThanOrEqual(0);
      expect(a.finger).toBeLessThanOrEqual(4);
      for (const b of fingers) {
        if (a.finger === b.finger) expect(a.at).toBe(b.at);
        if (a.finger && a.finger < b.finger) expect(a.at).toBeLessThanOrEqual(b.at);
      }
    }
    const frets = [0, ...s.notes.map((n) => n.at)];
    expect(Math.max(...frets) - Math.min(...frets)).toBeLessThan(shapeFrets(s));
    expect(shapeFrets(s)).toBeLessThanOrEqual(SHAPE_FRETS + 1);
  });

  it('stays near enough its root to fit the neck drawn around it', () => {
    for (const s of new Set([...all, ...TREE_SHAPES])) {
      const frets = [0, ...s.notes.map((n) => n.at)];
      expect(Math.min(...frets), s.id).toBeGreaterThanOrEqual(-AROUND_ROOT[0]);
      expect(Math.max(...frets), s.id).toBeLessThanOrEqual(AROUND_ROOT[1]);
    }
  });

  it('puts the root where it is told, on the neck and off the open strings', () => {
    const rng = seeded(1);
    for (const s of all) {
      for (const root of ROOTS) {
        const v = drawVoicing(s, { by: 'note', roots: [root] }, STANDARD_TUNING, null, rng);
        expect(v.root).toBe(root);
        expect(Math.min(v.rootFret, ...v.notes.map((n) => n.fret))).toBeGreaterThanOrEqual(1);
        expect(Math.max(...v.notes.map((n) => n.fret))).toBeLessThanOrEqual(FRET_COUNT);
      }
      for (const fret of ROOT_FRETS) {
        const v = at(s, fret);
        expect(v.rootFret).toBe(Math.max(fret, 1 - s.low));
        expect(v.notes.every((n) => n.fret >= 1)).toBe(true);
      }
    }
  });

  it('has the same chord 12 frets up, where the neck goes that far', () => {
    const s = chordShape('basic 7 x-3-5-3-5-x')!;
    const up = octaveUp(at(s, 3), STANDARD_TUNING)!;
    expect(up.rootFret).toBe(15);
    expect(up.notes.map((n) => n.midi)).toEqual(at(s, 3).notes.map((n) => n.midi + 12));
    // To fret 24, and no further.
    expect(octaveUp(at(s, 10), STANDARD_TUNING)).not.toBeNull();
    expect(octaveUp(at(s, 11), STANDARD_TUNING)).toBeNull();
  });

  it('moves the root from one chord to the next', () => {
    const rng = seeded(2);
    const s = packShapes('basic')[0];
    let last = drawVoicing(s, FRETS, STANDARD_TUNING, null, rng);
    for (let i = 0; i < 100; i++) {
      const next = drawVoicing(s, FRETS, STANDARD_TUNING, last, rng);
      expect(next.rootFret).not.toBe(last.rootFret);
      last = next;
    }
    // C# and Db are one note: with only those two there is nothing else to move to.
    expect(['C#', 'Db']).toContain(drawVoicing(s, { by: 'note', roots: ['C#', 'Db'] }, STANDARD_TUNING, { root: 'C#', rootFret: 9 }, rng).root);
    expect(drawVoicing(s, { by: 'note', roots: ['C#', 'Db', 'D'] }, STANDARD_TUNING, { root: 'C#', rootFret: 9 }, rng).root).toBe('D');
  });

  it('names chords as they are usually written', () => {
    const name = (id: string, fret: number) => {
      return chordName(at(chordShape(id)!, fret));
    };
    expect(name('basic maj7 8-x-9-9-8-x', 9)).toBe('Dbmaj7');
    expect(name('basic m7 8-x-8-8-8-x', 9)).toBe('C#m7');
    const bass = all.find((s) => s.bass)!;
    expect(chordName(at(bass, 3))).toMatch(/^[A-G][b#]?13\/[A-G][b#]?$/);
    expect(all.filter((s) => !s.rootPlayed).map((s) => s.type)).toEqual(['mMaj9', 'm11', '13b9']); // in the order they are learned
    for (const s of all.filter((x) => !x.rootPlayed)) {
      const v = at(s, 5);
      expect(v.notes.map((n) => cellKey(n.string, n.fret))).not.toContain(cellKey(s.rootString, v.rootFret));
    }
  });

  it('checks saved choices', () => {
    expect(isChordsConfig(DEFAULT_CHORDS)).toBe(true);
    expect(isChordsConfig({ ...DEFAULT_CHORDS, pack: 'basic' })).toBe(true); // saved before the chord tree
    expect(isChordsConfig({ ...DEFAULT_CHORDS, pack: 'jazz' })).toBe(false);
    expect(isChordsConfig({ ...DEFAULT_CHORDS, skip: [] })).toBe(true);
    expect(isChordsConfig({ ...DEFAULT_CHORDS, skip: TREE_SHAPES.map((s) => s.id) })).toBe(true);
    expect(isChordsConfig({ ...DEFAULT_CHORDS, skip: ['gone 1-2-3'] })).toBe(true);
    expect(isChordsConfig({ ...DEFAULT_CHORDS, skip: [5] })).toBe(false);
    expect(isChordsConfig({ ...DEFAULT_CHORDS, skip: ['x'.repeat(41)] })).toBe(false);
    expect(isChordsConfig({ ...DEFAULT_CHORDS, skip: Array(601).fill('x') })).toBe(false);
    expect(isChordsConfig({ ...DEFAULT_CHORDS, goal: 'learn' })).toBe(false);
    expect(isChordsConfig({ ...DEFAULT_CHORDS, fret: 0 })).toBe(false);
  });

  it('takes choices saved while sessions could be a review', () => {
    const { length: _, ...rest } = DEFAULT_CHORDS;
    const old = { ...rest, goal: 'review', by: 'note' } as unknown as ChordsConfig;
    expect(isChordsConfig(old)).toBe(true);
    expect(currentChords(old)).toEqual({ ...DEFAULT_CHORDS, by: 'note' });
    expect(roundLimit(currentChords(old))).toEqual({ goal: 'time', length: 3 });
    const now: ChordsConfig = { ...DEFAULT_CHORDS, goal: 'endless' };
    expect(currentChords(now)).toBe(now);
  });
});

const DAY = 86_400_000;
/** Noon on day n, in UTC. */
const noon = (n: number) => n * DAY + DAY / 2;
const shapes = packShapes('basic');
const n = (id: string) => chordShape(id)!.notes.length;
const play = (id: string, when: number, how: Partial<ChordTry> = {}): ChordTry => ({ at: when, shape: id, ms: n(id) * SRS.startPace, wrong: 0, shown: false, interrupted: false, strummed: false, ...how });
const [first, second] = shapes;

describe('chord deck', () => {
  it('grades a try by its mistakes, then its speed', () => {
    const deck = new ChordDeck(packShapes('basic'), 0);
    const g = (how: Partial<ChordTry>) => deck.grade(play(first.id, 0, how));
    const slow = { ms: n(first.id) * SRS.startPace * 2.1 };
    expect([g({ shown: true }), g({ wrong: 2 }), g({ wrong: 1 }), g(slow), g({}), g({ ms: 1000 })]).toEqual([1, 1, 2, 2, 3, 4]);
    expect(g({ ...slow, interrupted: true })).toBe(3); // a pause says nothing about speed
  });

  it('compares a strum only with strums', () => {
    const deck = new ChordDeck(packShapes('basic'), 0);
    const quick = { ms: n(first.id) * 400 };
    for (let i = 0; i < 30; i++) deck.add(play(first.id, noon(0) + i, { ...quick, strummed: true }));
    const g = (how: Partial<ChordTry>) => deck.grade(play(first.id, noon(0), how));
    expect(deck.pace('strummed')).toBe(400);
    expect(deck.pace('picked')).toBe(SRS.startPace);
    expect([g({ ...quick, strummed: true }), g(quick)]).toEqual([3, 4]);
    expect([g({ strummed: true }), g({})]).toEqual([2, 3]);
  });

  it('spaces a shape out as it holds, up to a month', () => {
    const deck = new ChordDeck(packShapes('basic'), 0);
    let day = 0;
    const gaps: number[] = [];
    for (let i = 0; i < 7; i++) {
      deck.add(play(first.id, noon(day)));
      const { due } = deck.cards.get(first.id)!;
      gaps.push(due - deck.day);
      day += due - deck.day;
    }
    expect(gaps).toEqual([1, 3, 8, 19, 30, 30, 30]);
  });

  it('waits longer after a new shape goes well than after a struggle', () => {
    const memory = (how: Partial<ChordTry>) => {
      const deck = new ChordDeck(packShapes('basic'), 0);
      deck.add(play(first.id, noon(0), how));
      return deck.cards.get(first.id)!;
    };
    const cards = [memory({ wrong: 2 }), memory({ wrong: 1 }), memory({}), memory({ ms: 1000 })];
    expect(cards.map((c) => c.steps)).toEqual([2, 1, 0, 0]);
    const s = cards.map((c) => c.memory.stability);
    expect(s).toEqual([...s].sort((a, b) => a - b));
    const d = cards.map((c) => c.memory.difficulty);
    expect(d).toEqual([...d].sort((a, b) => b - a));
  });

  it('counts only the first try of a day, and the returns of a shape being learned', () => {
    const deck = new ChordDeck(packShapes('basic'), 0);
    deck.add(play(first.id, noon(0)));
    const once = deck.cards.get(first.id)!;
    deck.add(play(first.id, noon(0) + 1000, { wrong: 3 }));
    expect(deck.cards.get(first.id)).toEqual(once);

    deck.add(play(first.id, noon(3), { wrong: 3 }));
    expect(deck.cards.get(first.id)).toMatchObject({ steps: 2, lapsed: true, held: false });
    deck.add(play(first.id, noon(3) + 1000));
    deck.add(play(first.id, noon(3) + 2000));
    expect(deck.cards.get(first.id)).toMatchObject({ steps: 0, lapsed: true, due: deck.day + 1 });
    expect(deck.progress(first.id)).toBe('learning');
    deck.add(play(first.id, noon(4)));
    expect(deck.progress(first.id)).toBe('known');
  });

  it('starts its day at 4 in the morning, local time', () => {
    const deck = new ChordDeck(packShapes('basic'), 480); // UTC-8
    const local = (day: number, hour: number) => day * DAY + (hour + 8) * 3_600_000;
    deck.add(play(first.id, local(5, 23)));
    deck.to(local(6, 3));
    expect(deck.day).toBe(5);
    deck.to(local(6, 4));
    expect(deck.day).toBe(6);
  });

  it('has every shape not yet played for new ones, in order', () => {
    const deck = new ChordDeck(shapes.slice(0, 4), 0);
    expect(deck.open()).toEqual(shapes.slice(0, 4));
    deck.add(play(second.id, noon(0)));
    expect(deck.open()).toEqual([shapes[0], shapes[2], shapes[3]]);
  });

  it('has room for new shapes as those met are known, and less when some are due', () => {
    const deck = new ChordDeck(shapes, 0);
    expect(deck.room()).toBe(SRS.room);
    for (const s of shapes.slice(0, 5)) deck.add(play(s.id, noon(0)));
    expect(deck.room()).toBe(SRS.room - 5);
    for (const s of shapes.slice(0, 4)) deck.add(play(s.id, noon(1)));
    expect(deck.room()).toBe(SRS.room - 1);
    deck.add(play(shapes[4].id, noon(1), { wrong: 2 }));
    expect(deck.room()).toBe(SRS.room - 1);
    deck.to(noon(20));
    expect(deck.room()).toBe(SRS.room - 5);
    for (const s of shapes.slice(0, 15)) deck.add(play(s.id, noon(20), { wrong: 2 }));
    expect(deck.room()).toBe(0);
  });

  it('asks nothing that is skipped, and remembers it', () => {
    const tries = [play(first.id, noon(0)), play(second.id, noon(0), { wrong: 2 })];
    const deck = chordDeck(tries, [second], noon(5), 0);
    expect(deck.dueNow().map((c) => c.shape.id)).toEqual([second.id]);
    expect(deck.practised().map((c) => c.shape.id)).toEqual([second.id]);
    expect(deck.open()).toEqual([]);
    expect(deck.room()).toBe(SRS.room - 1);
    expect(deck.progress(first.id)).toBe('learning');
    const again = chordDeck(tries, [first, second], noon(5), 0);
    expect(again.dueNow().length).toBe(2);
    expect(again.cards).toEqual(deck.cards);
    const none = chordDeck(tries, [], noon(5), 0);
    expect(new ChordQueue(none).next()).toBeNull();
    expect(new ChordQueue(none, [[first]]).next()).toBeNull();
    // With all its shapes skipped a picked chord leaves the turns to the mix, if that was asked for.
    expect(new ChordQueue(deck, [[first]], true).next()).toBe(second);
    expect(new ChordQueue(deck, [[first]]).next()).toBeNull();
  });
});

interface Session {
  picks?: readonly (readonly ChordShape[])[];
  others?: boolean;
  how?: (id: string, time: number) => Partial<ChordTry>;
}

/** Play `length` chords as the page does, asked three ahead. */
function playSession(deck: ChordDeck, day: number, length: number, { picks, others, how = () => ({}) }: Session = {}) {
  deck.to(noon(day));
  const queue = new ChordQueue(deck, picks, others);
  const waiting: ChordShape[] = [];
  const played: string[] = [];
  const fresh: string[] = [];
  const times = new Map<string, number>();
  while (played.length < length) {
    while (waiting.length < 3) {
      const s = queue.next();
      if (!s) break;
      waiting.push(s);
    }
    const s = waiting.shift();
    if (!s) break;
    times.set(s.id, (times.get(s.id) ?? 0) + 1);
    if (!deck.cards.has(s.id)) fresh.push(s.id);
    deck.add(play(s.id, noon(day) + played.length, how(s.id, times.get(s.id)!)));
    queue.done();
    played.push(s.id);
  }
  return { played, fresh };
}
const names = (ids: string[]) => ids.map((id) => treeChord(id)!.id);
const chord = (id: string) => TREE.find((c) => c.id === id)!.shapes.map((s) => s.shape);
const noRepeats = (played: string[]) => played.every((id, i) => id !== played[i - 1]);

describe('the mix', () => {
  const TRIADS = ['major', 'minor', 'diminished', 'augmented'];

  it('has every shape once, its chords in lesson order, all of them before any but the simplest is done', () => {
    expect(new Set(MIX_SHAPES)).toEqual(new Set(TREE_SHAPES));
    expect(MIX_SHAPES.length).toBe(TREE_SHAPES.length);
    const order = names(MIX_SHAPES.map((s) => s.id));
    expect(order.slice(0, 8)).toEqual([...TRIADS, ...TRIADS]);
    // No lesson is begun before the ones ahead of it.
    expect([...new Set(MIX_SHAPES.map((s) => treeChord(s.id)!.lesson))]).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    const begun = Math.max(...TREE.map((c) => MIX_SHAPES.findIndex((s) => c.shapes.some((x) => x.shape === s))));
    expect(order.lastIndexOf('mb6')).toBeGreaterThan(begun);
  });

  it('starts someone new on the first lessons, and no more than there is room for', () => {
    const deck = new ChordDeck(MIX_SHAPES, 0);
    const { played, fresh } = playSession(deck, 0, 60);
    expect(fresh).toEqual(MIX_SHAPES.slice(0, SRS.room).map((s) => s.id));
    expect(played.length).toBe(60);
    expect(noRepeats(played)).toBe(true);
    // The next day's go on from there, once some of the first are known.
    const next = playSession(deck, 1, 60);
    expect(next.fresh.length).toBeGreaterThan(3);
    expect(next.played.slice(0, 2).every((id) => fresh.includes(id))).toBe(true);
    expect(next.fresh).toEqual(MIX_SHAPES.slice(SRS.room, SRS.room + next.fresh.length).map((s) => s.id));
  });

  it('brings a new shape back once, and a failed one twice, with others between', () => {
    const places = (wrong: number) => {
      const { played } = playSession(new ChordDeck(MIX_SHAPES, 0), 0, 14, { how: (id, time) => ({ wrong: id === MIX_SHAPES[0].id && time === 1 ? wrong : 0 }) });
      return played.flatMap((id, i) => (id === MIX_SHAPES[0].id ? [i] : []));
    };
    expect(places(0).slice(0, 2)).toEqual([0, SRS.steps[0]]);
    const [a, b, c] = places(2);
    expect([a, b]).toEqual([0, SRS.steps[0]]);
    expect(c - b).toBeGreaterThanOrEqual(SRS.steps[1]);
  });

  it('asks what is due, with a new one now and then', () => {
    const deck = new ChordDeck(MIX_SHAPES, 0);
    for (const s of MIX_SHAPES.slice(0, 8)) deck.add(play(s.id, noon(0)));
    const { played, fresh } = playSession(deck, 1, 6);
    const due = new Set(MIX_SHAPES.slice(0, 8).map((s) => s.id));
    expect(played.filter((id) => due.has(id)).length).toBeGreaterThanOrEqual(4);
    expect(fresh.length).toBeGreaterThan(0);
  });

  it('brings in nothing new while too much is due', () => {
    const deck = new ChordDeck(MIX_SHAPES, 0);
    for (const s of MIX_SHAPES.slice(0, 30)) deck.add(play(s.id, noon(0)));
    expect(playSession(deck, 9, 15).fresh).toEqual([]);
  });

  it('a steady player meets every chord in a few months, and no day piles up', () => {
    const rng = seeded(7);
    const deck = new ChordDeck(MIX_SHAPES, 0);
    let most = 0;
    for (let day = 0; day < 90; day++) {
      playSession(deck, day, 45, { how: () => ({ wrong: rng() < 0.08 ? 2 : rng() < 0.15 ? 1 : 0 }) });
      most = Math.max(most, deck.dueNow().length);
      expect(SRS.room - deck.room()).toBeLessThanOrEqual(SRS.room);
    }
    expect(new Set(names([...deck.cards.keys()])).size).toBeGreaterThan(44);
    expect(most).toBeLessThan(45);
  });

  it('someone who forgets a lot gets fewer new ones, not a pile', () => {
    const met = (miss: number) => {
      const rng = seeded(3);
      const deck = new ChordDeck(MIX_SHAPES, 0);
      for (let day = 0; day < 21; day++) playSession(deck, day, 40, { how: () => ({ wrong: rng() < miss ? 2 : 0 }) });
      return deck.cards.size;
    };
    expect(met(0.4)).toBeLessThan(met(0.05) / 1.5);
  });
});

describe('picked chords', () => {
  const maj13 = chord('maj13');
  /** Someone with the first 20 shapes known. */
  const along = () => {
    const deck = new ChordDeck(MIX_SHAPES, 0);
    for (const day of [0, 1]) for (const s of MIX_SHAPES.slice(0, 20)) deck.add(play(s.id, noon(day)));
    return deck;
  };

  it('are all that is asked, in turn when there are several', () => {
    const one = playSession(along(), 2, 24, { picks: [maj13] });
    expect(new Set(one.played)).toEqual(new Set(maj13.map((s) => s.id)));
    expect(noRepeats(one.played)).toBe(true);
    const two = playSession(along(), 2, 24, { picks: [maj13, chord('7b9')] });
    expect(names(two.fresh).slice(0, 4)).toEqual(['maj13', '7b9', 'maj13', '7b9']);
  });

  it('take every other turn with other chords added', () => {
    const { played } = playSession(along(), 2, 24, { picks: [maj13], others: true });
    expect(names(played).map((c) => c === 'maj13')).toEqual(played.map((_, i) => i % 2 === 0));
  });

  it('can be started when the mix has no room, and then leave it none', () => {
    const deck = new ChordDeck(MIX_SHAPES, 0);
    for (const s of MIX_SHAPES.slice(0, SRS.room)) deck.add(play(s.id, noon(0)));
    expect(deck.room()).toBe(0);
    expect(playSession(deck, 0, 20, { picks: [maj13] }).fresh.length).toBe(maj13.length);
    expect(playSession(deck, 0, 20).fresh).toEqual([]);
  });

  it('a whole lesson comes a few shapes of each chord at a time, with those due before more', () => {
    const picks = TREE.filter((c) => c.lesson === 0).map((c) => c.shapes.map((s) => s.shape));
    const deck = new ChordDeck(MIX_SHAPES, 0);
    const { played, fresh } = playSession(deck, 0, 100, { picks });
    expect(names(fresh)).toEqual(Array(3).fill(['major', 'minor', 'diminished', 'augmented']).flat());
    expect(noRepeats(played)).toBe(true);
    const next = playSession(deck, 1, 40, { picks });
    expect(next.played.slice(0, 2).every((id) => fresh.includes(id))).toBe(true);
    expect(next.fresh.length).toBeGreaterThan(3);
    expect(next.played.filter((id) => fresh.includes(id)).length).toBeGreaterThanOrEqual(fresh.length);
  });

  it('are in the mix the next day', () => {
    const deck = along();
    playSession(deck, 2, 20, { picks: [maj13] });
    expect(names(playSession(deck, 3, 20).played)).toContain('maj13');
  });

  it('never run dry, whatever is picked, skipped and played', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rng = seeded(seed);
      const deck = new ChordDeck(MIX_SHAPES.filter(() => rng() < (seed % 2 ? 0.8 : 0.02)), 0);
      if (!deck.shapes.length) continue;
      for (let day = 0; day < 6; day++) {
        const picks = TREE.filter(() => rng() < 0.05).map((c) => c.shapes.map((s) => s.shape));
        const others = !picks.flat().some((s) => deck.has(s.id)) || rng() < 0.5;
        expect(playSession(deck, day, 40, { picks, others, how: () => ({ wrong: Math.floor(rng() * 3) }) }).played.length, `seed ${seed}`).toBe(40);
      }
    }
  });
});

it('chord stats: time per note, and tries with a mistake', () => {
  const stats = chordStats([
    play(first.id, 1, { ms: 1000 * n(first.id) }),
    play(first.id, 2, { ms: 2000 * n(first.id), wrong: 1 }),
    play(first.id, 3, { ms: 99_000, interrupted: true }),
    play(second.id, 4, { shown: true }),
  ]);
  expect(stats.get(first.id)).toEqual({ n: 3, total: 3, meanMs: 1500, errorRate: 1 / 3 });
  expect(stats.get(second.id)!.errorRate).toBe(1);
});

it('answers come back from the server as they were played', () => {
  const answer = (i: number, how: Partial<AttemptRecord>): AttemptRecord => ({
    id: `chord-${i}`, segmentId: 'segment-1', at: 1000 + i, root: 'C', interval: '1', targetPc: 0, responseMs: 4000 + i, interrupted: false,
    autoPaused: false, wrong: [], source: 'helper', mode: 'chord-shapes', midi: 48, string: 6, fret: 8, shape: first.id, shown: false, ...how,
  });
  const records = [answer(0, {}), answer(1, { shape: second.id, wrong: [47, 47], shown: true }), answer(2, { root: 'D', fret: 10, interrupted: true }),
    answer(4, { picks: [[6, 3000], [4, 3000], [3, 3000]] }), answer(5, { picks: [[6, 900], [4, 3000], [3, 3000]] })];
  const tries = stored(records, 'chord-shapes', 'guitar').map((a) => chordTry(a));
  expect(tries).toEqual(records.map((a) => chordTry(a)));
  expect(tries[1]).toEqual({ at: 1001, shape: second.id, ms: 4001, wrong: 2, shown: true, interrupted: false, strummed: false });
  expect(tries.map((t) => t?.strummed)).toEqual([false, false, false, true, false]);
  // A shape the app no longer has is left out.
  expect(chordTry(answer(3, { shape: 'basic maj7 0-0-0-0-0-0' }))).toBeNull();
});
