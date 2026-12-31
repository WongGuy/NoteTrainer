// The ways to play a chart's chord: every shape the app has whose notes are that chord's,
// wherever it fits on the neck. The player picks one by playing it.

import { chordTones, type ChartChord, type ChordTone } from './chart';
import { CHART_SHAPES, CHORD_PACKS, PACK_CHORDS, voicing, type ChordShape, type Voicing } from './chordShapes';
import { interval, mod12, pitchClass } from './theory';

/** The highest fret a shape is taken at. */
const TOP_FRET = 17;

const SHAPES: readonly ChordShape[] = [...CHORD_PACKS.flatMap((p) => PACK_CHORDS[p].flatMap((c) => c.shapes)), ...CHART_SHAPES];

const semitones = (label: string) => mod12(interval(label).semitones);

/** Every tone of these, as a key: the same for two names of one chord. */
const sound = (tones: readonly ChordTone[]) =>
  tones
    .map((t) => semitones(t.interval))
    .sort((a, b) => a - b)
    .join();

/** What each shape's own name means, by its sound. Undefined for a name charts don't have. */
const NAMED = new Map(SHAPES.map((s) => [s, chordTones(s.quality)] as const).map(([s, tones]) => [s, tones ? sound(tones) : undefined]));

/** The tones a shape may leave out, as the ear fills them in: the root, a plain 5th, a half-diminished one, and the 9th under an 11th or 13th. */
function optional(tones: readonly ChordTone[]): Set<number> {
  const has = (i: string) => tones.some((t) => t.interval === i);
  const out = new Set<number>([0]);
  if (tones.some((t) => t.part === '7') && (has('5') || (has('b5') && has('b3')))) out.add(semitones(has('5') ? '5' : 'b5'));
  if (has('9') && (has('11') || has('13'))) out.add(semitones('9'));
  return out;
}

interface Fit {
  shape: ChordShape;
  /** Semitones from the chord's root up to the shape's own: an Am7 is a C6, too. */
  up: number;
  /** The chord it was taken for, whose names its notes go by. */
  tones: readonly ChordTone[];
}

function fits(tones: readonly ChordTone[]): Fit[] {
  const all = new Set(tones.map((t) => semitones(t.interval)));
  const free = optional(tones);
  const needed = [...all].filter((t) => !free.has(t));
  const name = sound(tones);
  const found: Fit[] = [];
  for (let up = 0; up < 12; up++) {
    for (const shape of SHAPES) {
      const notes = new Set(shape.notes.map((n) => mod12(semitones(n.label) + up)));
      if (![...notes].every((n) => all.has(n))) continue;
      // As another chord's shape it has to have the root, or it would be too little of this one.
      const enough = needed.every((n) => notes.has(n)) && (up ? notes.has(0) : true);
      if (enough || (!up && NAMED.get(shape) === name)) found.push({ shape, up, tones });
    }
  }
  return found;
}

/** The chord with less in it, a step at a time: without its last extension, then with a plain 5th. */
function simpler(tones: readonly ChordTone[]): ChordTone[] | null {
  // Extensions come last.
  const extra = tones.length - 1;
  if (tones[extra].part === 'ext') return tones.filter((_, i) => i !== extra);
  // A 7sus with its third added back: without it again.
  const thirds = tones.filter((t) => t.part === '3');
  if (thirds.length > 1) return tones.filter((t) => t !== thirds[0]);
  if (tones.some((t) => t.part === '5' && t.interval !== '5')) return tones.map((t) => (t.part === '5' ? { ...t, interval: '5' } : t));
  return null;
}

/** "Alt" leaves it to the player which way the 5th and the 9th are altered. */
const ALTERED = ['7#5#9', '7b5#9', '7#5b9', '7b5b9'];

const known = new Map<string, Fit[]>();

/** The shapes that are this chord, or the nearest simpler one that has any. */
function shapesOf(quality: string): Fit[] {
  let got = known.get(quality);
  if (!got) {
    got = [];
    if (/alt/.test(quality)) got = ALTERED.flatMap((q) => shapesOf(q));
    let tones = got.length ? null : chordTones(quality);
    while (tones && !(got = fits(tones)).length) tones = simpler(tones);
    known.set(quality, got);
  }
  return got;
}

/** The shape as one of this chord's: its intervals counted from the chord's root, which may not be the shape's own. */
function seenFrom({ shape, up, tones }: Fit): ChordShape {
  const name = new Map(tones.map((t) => [semitones(t.interval), t.interval]));
  const notes = shape.notes.map((n) => ({ ...n, label: name.get(mod12(semitones(n.label) + up)) ?? n.label }));
  if (!up) return { ...shape, notes };
  const root = notes.find((n) => n.label === '1')!;
  return {
    ...shape,
    rootString: root.string,
    rootPlayed: true,
    notes: notes.map((n) => ({ ...n, at: n.at - root.at })),
    low: Math.min(...notes.map((n) => n.at)) - root.at,
  };
}

/** Its notes, low to high, as a key: what can be heard of it. */
const soundOf = (notes: readonly number[]): string => [...notes].sort((a, b) => a - b).join();
const midisOf = (v: Voicing): number[] => v.notes.map((n) => n.midi);

/** Every way to play one chord. A class, so that Svelte leaves the long list in it alone. */
export class Ways {
  constructor(readonly list: readonly Voicing[]) {}

  /** The ones with all of these notes in them. */
  with(midis: readonly number[]): Voicing[] {
    return this.list.filter((v) => midis.every((m) => v.notes.some((n) => n.midi === m)));
  }

  /** The ones with these notes and no others. */
  exactly(midis: readonly number[]): Voicing[] {
    const sound = soundOf(midis);
    return this.list.filter((v) => soundOf(midisOf(v)) === sound);
  }

  /** What each sounds like, low to high: a list for the detector, without the ones that differ only in their strings. */
  get sounds(): number[][] {
    return [...new Set(this.list.map((v) => soundOf(midisOf(v))))].map((s) => s.split(',').map(Number));
  }
}

/** Every way to play the chord, the ones drilled first. Open strings count. */
export function waysToPlay({ root, quality }: Pick<ChartChord, 'root' | 'quality'>, tuning: readonly number[]): Ways {
  const ways: Voicing[] = [];
  for (const fit of shapesOf(quality)) {
    const seen = seenFrom(fit);
    const high = Math.max(...seen.notes.map((n) => n.at));
    const first = mod12(pitchClass(root) - tuning[tuning.length - seen.rootString]);
    for (let fret = first; fret + high <= TOP_FRET; fret += 12) if (fret + seen.low >= 0) ways.push(voicing(seen, root, fret, tuning));
  }
  return new Ways(ways);
}

/** The chord has a way to be played. */
export const playable = (quality: string): boolean => shapesOf(quality).length > 0;

const middle = (v: Voicing) => v.notes.reduce((sum, n) => sum + n.fret, 0) / v.notes.length;
const topString = (v: Voicing) => v.notes[v.notes.length - 1].string;

/** Where the first chord is suggested: about here. */
const START_FRET = 5;

/** The way nearest the last chord played, for the hand and the ear: about as high on the neck, and on the same strings. */
export function nearest(ways: readonly Voicing[], last: Voicing | null): Voicing {
  let best = ways[0];
  let least = Infinity;
  for (const v of ways) {
    const { notes, rootString } = v.shape;
    const cost =
      Math.abs(middle(v) - (last ? middle(last) : START_FRET)) +
      (last ? Math.abs(topString(v) - topString(last)) + Math.abs(notes.length - last.notes.length) / 2 : 0) +
      // Its root in the bass, if it can be, and no open strings: which of those there are is luck.
      (notes[0].string !== rootString ? 2 : 0) +
      (notes.length < 3 ? 2 : 0) +
      (v.notes.some((n) => n.fret === 0) || v.rootFret + v.shape.low < 1 ? 6 : 0);
    if (cost < least) [best, least] = [v, cost];
  }
  return best;
}
