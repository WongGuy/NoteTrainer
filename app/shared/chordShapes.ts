// The chord shapes the Chords drill teaches, as in The Jazz Guitar Chord Dictionary
// (Dirk Laukens, jazzguitar.be): its basic, shell, extended and altered chords. Fingers are the
// book's, but for the few shapes it prints with fingers crossed or missing. A shape
// is the same wherever its root is, so it is one thing to learn. After them, the shapes
// that only count when a chart's chord is played (chordWays.ts).

import { aiShape } from './ai';
import { tonicName } from './chart';
import { FRET_COUNT, pitchAt } from './fretboard';
import { interval, mod12, pitchClass, spellInterval } from './theory';
import type { RootChoice } from './intervals';

export const CHORD_PACKS = ['basic', 'shell', 'extension', 'altered'] as const;
export type ChordPack = (typeof CHORD_PACKS)[number];
export const isChordPack = (v: unknown): v is ChordPack => (CHORD_PACKS as readonly unknown[]).includes(v);

/**
 * Every shape on a C root, by pack and chord, in the order they are learned.
 *
 * Frets | intervals | fingers, each from the low E up (T: thumb), and then what sets
 * a shape apart from its chord: its own name, the interval in the bass (/b7), or
 * where the root would be (string:fret) when it isn't played.
 *
 * A shape's id is made of its pack, chord and frets, and answers are saved under it:
 * change those and what was learned of it is lost. Two chords with the same frets
 * (°7 and m6) are two shapes when their intervals differ. Shells of m7b5 are left
 * out: they are the m7's, interval for interval.
 */
const SHAPES: Record<ChordPack, [type: string, shapes: string[]][]> = {
  basic: [
    ['maj7', [
      '8 x 9 9 8 x | 1 7 3 5 | 1 3 4 2',
      'x 3 5 4 5 x | 1 5 7 3 | 1 3 2 4',
      'x 3 x 4 5 3 | 1 7 3 5 | 1 2 4 1',
      'x 15 14 12 12 x | 1 3 5 7 | 4 3 1 1',
      'x x 10 12 12 12 | 1 5 7 3 | 1 4 4 4',
      'x x 10 9 8 7 | 1 3 5 7 | 4 3 2 1',
    ]],
    ['7', [
      '8 x 8 9 8 x | 1 b7 3 5 | 1 1 2 1',
      'x 3 5 3 5 x | 1 5 b7 3 | 1 3 1 4',
      'x 3 x 3 5 3 | 1 b7 3 5 | 1 1 4 1',
      'x 3 2 3 1 x | 1 3 b7 1 | 3 2 4 1',
      'x x 10 12 11 12 | 1 5 b7 3 | 1 3 2 4',
    ]],
    ['m7', [
      '8 x 8 8 8 x | 1 b7 b3 5 | 2 1 1 1',
      'x 3 5 3 4 x | 1 5 b7 b3 | 1 3 1 2',
      'x 3 x 3 4 3 | 1 b7 b3 5 | 1 1 2 1',
      'x 3 1 3 4 x | 1 b3 b7 b3 | 2 1 3 4',
      'x 3 1 3 1 x | 1 b3 b7 1 | 3 1 4 1',
      'x x 10 12 11 11 | 1 5 b7 b3 | 1 4 2 3',
    ]],
    ['m7b5', [
      '8 x 8 8 7 x | 1 b7 b3 b5 | 2 3 4 1',
      'x 3 4 3 4 x | 1 b5 b7 b3 | 1 3 2 4',
      'x 3 x 3 4 2 | 1 b7 b3 b5 | 2 3 4 1',
      'x x 10 11 11 11 | 1 b5 b7 b3 | 1 3 3 3',
    ]],
    ['°7', [
      '8 x 7 8 7 x | 1 bb7 b3 b5 | 2 1 3 1',
      'x 3 4 2 4 x | 1 b5 bb7 b3 | 2 3 1 4',
      'x 3 x 2 4 2 | 1 bb7 b3 b5 | 2 1 4 1',
      'x x 10 11 10 11 | 1 b5 bb7 b3 | 1 3 2 4',
    ]],
  ],
  shell: [
    ['maj7', [
      '8 7 9 x x x | 1 3 7 | 2 1 4',
      '8 x 9 9 x x | 1 7 3 | 1 3 4',
      'x 3 2 4 x x | 1 3 7 | 2 1 4',
      'x 3 x 4 5 x | 1 7 3 | 1 3 4',
    ]],
    ['7', [
      '8 7 8 x x x | 1 3 b7 | 2 1 3',
      '8 x 8 9 x x | 1 b7 3 | 1 2 4',
      'x 3 2 3 x x | 1 3 b7 | 2 1 3',
      'x 3 x 3 5 x | 1 b7 3 | 1 2 4',
    ]],
    ['m7', [
      '8 6 8 x x x | 1 b3 b7 | 2 1 3',
      '8 x 8 8 x x | 1 b7 b3 | 2 3 3',
      'x 3 1 3 x x | 1 b3 b7 | 2 1 3',
      'x 3 x 3 4 x | 1 b7 b3 | 1 2 4',
    ]],
    ['6', [
      '8 7 7 x x x | 1 3 6 | 2 1 1',
      '8 x 7 9 x x | 1 6 3 | 2 1 4',
      'x 3 2 2 x x | 1 3 6 | 2 1 1',
      'x 3 x 2 5 x | 1 6 3 | 2 1 4',
    ]],
    ['m6', [
      '8 6 7 x x x | 1 b3 6 | 3 1 2',
      '8 x 7 8 x x | 1 6 b3 | 2 1 3',
      'x 3 1 2 x x | 1 b3 6 | 3 1 2',
      'x 3 x 2 4 x | 1 6 b3 | 2 1 4',
    ]],
    ['°7', [
      '8 6 7 x x x | 1 b3 bb7 | 3 1 2',
      '8 x 7 8 x x | 1 bb7 b3 | 2 1 3',
      'x 3 1 2 x x | 1 b3 bb7 | 3 1 2',
      'x 3 x 2 4 x | 1 bb7 b3 | 2 1 4',
    ]],
  ],
  extension: [
    ['6', [
      '8 x 7 9 8 x | 1 6 3 5 | 2 1 4 3',
      'x 3 5 2 5 x | 1 5 6 3 | 2 3 1 4',
      'x 3 2 2 1 x | 1 3 6 1 | 4 2 3 1',
      'x x 10 12 10 12 | 1 5 6 3 | 1 3 1 4',
    ]],
    ['6/9', [
      '8 x 7 7 8 x | 1 6 9 5 | 2 1 1 3',
      'x 3 2 2 3 x | 1 3 6 9 | 2 1 1 3',
      'x x 10 9 10 10 | 1 3 6 9 | 2 1 3 4',
    ]],
    ['maj9', [
      '8 x 9 9 8 10 | 1 7 3 5 9 | T 2 3 1 4',
      '8 7 9 7 x x | 1 3 7 9 | 2 1 4 1',
      'x 3 2 4 3 x | 1 3 7 9 | 2 1 4 3',
      '8 x 9 7 8 x | 1 7 9 5 | 2 4 1 3',
      'x 3 5 4 3 3 | 1 5 7 9 5 | 1 3 2 1 1',
      'x x 10 12 12 10 | 1 5 7 9 | 1 3 4 1',
    ]],
    ['maj13', [
      '8 x 9 9 10 x | 1 7 3 13 | 1 2 3 4',
      '8 7 7 7 8 7 | 1 3 13 9 5 7 | 2 1 1 1 3 1',
      '8 7 7 7 7 7 | 1 3 13 9 #11 7 | 2 1 1 1 1 1 | maj13#11',
      'x 3 x 4 5 5 | 1 7 3 13 | 1 2 4 4',
      'x 15 14 14 12 x | 1 3 13 7 | 4 3 2 1',
    ]],
    ['maj7#11', [
      '8 x 9 9 7 x | 1 7 3 #11 | 2 3 4 1',
      'x x 10 9 7 7 | 1 3 #11 7 | 4 3 1 1',
      'x 3 x 4 5 2 | 1 7 3 #11 | 2 3 4 1',
      'x 3 2 4 3 2 | 1 3 7 9 #11 | 2 1 4 3 1 | maj9#11',
      'x 3 2 2 3 2 | 1 3 6 9 #11 | 2 1 1 3 1 | 6/9#11',
    ]],
    ['maj7#5', [
      '8 x 9 9 9 x | 1 7 3 #5 | 1 3 3 3',
      'x 15 14 13 12 x | 1 3 #5 7 | 4 3 2 1',
      'x 3 6 4 5 x | 1 #5 7 3 | 1 4 2 3',
      'x 3 x 4 5 4 | 1 7 3 #5 | 1 2 4 3',
      'x x 10 9 9 7 | 1 3 #5 7 | 4 2 3 1',
    ]],
    ['9', [
      '8 x 8 7 5 x | 1 b7 9 3 | 3 4 2 1',
      '8 x 8 9 8 10 | 1 b7 3 5 9 | 1 1 2 1 4',
      'x 3 2 3 3 3 | 1 3 b7 9 5 | 2 1 3 3 3',
      'x x 10 9 11 10 | 1 3 b7 9 | 2 1 4 3',
      '8 x 8 7 8 x | 1 b7 9 5 | 2 3 1 4',
    ]],
    ['13', [
      '8 x 8 9 10 x | 1 b7 3 13 | 1 1 2 4',
      '8 x 8 9 10 10 | 1 b7 3 13 9 | 1 1 2 4 4',
      'x 3 2 3 3 5 | 1 3 b7 9 13 | 2 1 3 3 4',
      'x 1 2 2 1 x | b7 3 13 1 | 1 2 3 1 | /b7',
    ]],
    ['7sus4', [
      'x 3 5 3 6 x | 1 5 b7 4 | 1 3 1 4',
      '8 x 8 10 8 x | 1 b7 4 5 | 1 1 3 1',
      'x x 10 12 11 13 | 1 5 b7 4 | 1 3 2 4',
    ]],
    ['9sus4', [
      '8 x 8 7 6 x | 1 b7 9 4 | 3 4 2 1',
      'x 3 3 3 3 x | 1 4 b7 9 | 1 1 1 1',
      'x 3 x 3 3 1 | 1 b7 9 4 | 2 3 4 1',
      'x x 10 10 11 10 | 1 4 b7 9 | 1 1 2 1',
      '8 x 8 10 8 10 | 1 b7 4 5 9 | 1 1 3 1 4',
    ]],
    ['13sus4', [
      '8 x 8 10 10 8 | 1 b7 4 13 1 | 1 1 3 4 1',
      '8 x 8 10 10 10 | 1 b7 4 13 9 | 1 1 4 4 4',
      'x 3 3 3 3 5 | 1 4 b7 9 13 | 1 1 1 1 4',
    ]],
    ['m6', [
      '8 x 7 8 8 x | 1 6 b3 5 | 2 1 3 4',
      'x 3 5 2 4 x | 1 5 6 b3 | 2 4 1 3',
      'x 3 1 2 1 x | 1 b3 6 1 | 3 1 2 1',
      'x 3 x 2 4 3 | 1 6 b3 5 | 2 1 4 3',
      'x x 10 12 10 11 | 1 5 6 b3 | 1 3 1 2',
    ]],
    ['m9', [
      '8 x 8 8 8 10 | 1 b7 b3 5 9 | 1 1 1 1 4',
      'x 3 1 3 3 x | 1 b3 b7 9 | 2 1 3 4',
      'x x 10 8 11 10 | 1 b3 b7 9 | 2 1 4 3',
    ]],
    ['m11', [
      '8 x 8 8 6 x | 1 b7 b3 11 | 2 3 4 1',
      'x 3 x 3 4 1 | 1 b7 b3 11 | 2 3 4 1',
      'x x 1 3 3 1 | b3 b7 9 11 | 1 3 4 1 | 5:3',
    ]],
    ['mMaj7', [
      '8 10 9 8 8 x | 1 5 7 b3 5 | 1 3 2 1 1',
      'x 3 5 4 4 x | 1 5 7 b3 | 1 4 2 3',
      'x 3 5 4 4 3 | 1 5 7 b3 5 | 1 4 2 3 1',
      'x 15 13 12 12 x | 1 b3 5 7 | 4 2 1 1',
      'x x 10 12 12 11 | 1 5 7 b3 | 1 3 4 2',
    ]],
    ['mMaj9', [
      '8 x 9 8 8 10 | 1 7 b3 5 9 | 1 2 1 1 4',
      'x 6 5 4 3 x | b3 5 7 9 | 4 3 2 1 | 5:3',
      'x 3 1 4 3 x | 1 b3 7 9 | 2 1 4 3',
    ]],
  ],
  altered: [
    ['7b9', [
      '8 x 8 9 8 9 | 1 b7 3 5 b9 | 1 1 2 1 3',
      'x 3 2 3 2 x | 1 3 b7 b9 | 3 1 4 2',
      'x x 10 9 11 9 | 1 3 b7 b9 | 2 1 4 1',
      '8 x 8 6 5 x | 1 b7 b9 3 | 3 4 2 1',
    ]],
    ['7#9', [
      'x 3 2 3 4 x | 1 3 b7 #9 | 2 1 3 4',
      '8 x 8 9 8 11 | 1 b7 3 5 #9 | 1 1 2 1 4',
      '8 7 8 8 x x | 1 3 b7 #9 | 2 1 3 4',
      'x x 10 9 11 11 | 1 3 b7 #9 | 2 1 4 4',
    ]],
    ['7#11', [
      '8 x 8 9 7 x | 1 b7 3 #11 | 2 3 4 1',
      'x 3 4 3 5 3 | 1 #11 b7 3 5 | 1 2 1 4 1',
      '8 9 8 9 8 x | 1 #11 b7 3 5 | 1 2 1 3 1',
      'x 3 2 3 3 2 | 1 3 b7 9 #11 | 2 1 3 4 1 | 9#11',
      'x 3 2 2 3 2 | 1 3 13 9 #11 | 2 1 1 3 1 | 13#11',
    ]],
    ['7b13', [
      '8 x 8 9 9 8 | 1 b7 3 b13 1 | 1 1 2 3 1',
      'x 3 x 3 5 4 | 1 b7 3 b13 | 1 1 3 2',
      'x x 10 13 11 12 | 1 b13 b7 3 | 1 4 2 3',
      'x 1 2 1 1 x | b7 3 b13 1 | 1 2 1 1 | /b7',
    ]],
    ['13b9', [
      '8 x 8 9 10 9 | 1 b7 3 13 b9 | 1 1 2 4 3',
      '8 x 8 6 5 5 | 1 b7 b9 3 13 | 3 4 2 1 1',
      'x x 2 3 2 5 | 3 b7 b9 13 | 1 2 1 4 | 5:3',
      '8 x 8 9 10 11 | 1 b7 3 13 #9 | 1 1 2 3 4 | 13#9',
    ]],
    ['7b5b9', [
      'x 3 2 3 2 2 | 1 3 b7 b9 b5 | 2 1 3 1 1',
      '8 x 8 9 7 9 | 1 b7 3 b5 b9 | T 2 3 1 4',
      '8 x 8 6 7 6 | 1 b7 b9 b5 b7 | 3 4 1 2 1',
    ]],
    ['7b5#9', [
      'x 3 2 3 4 2 | 1 3 b7 #9 b5 | 2 1 3 4 1',
      '8 x 8 9 7 11 | 1 b7 3 b5 #9 | T 2 3 1 4',
    ]],
    ['7#5b9', [
      '8 x 8 9 9 9 | 1 b7 3 #5 b9 | 1 2 4 4 4',
      'x 3 2 3 2 4 | 1 3 b7 b9 #5 | 2 1 3 1 4',
    ]],
    ['7#5#9', [
      'x 3 2 3 4 4 | 1 3 b7 #9 #5 | 2 1 3 4 4',
      '8 x 8 9 9 11 | 1 b7 3 #5 #9 | 1 1 3 3 4',
    ]],
    ['7b9sus4', [
      '8 x 8 6 6 x | 1 b7 b9 4 | 3 4 1 1',
      '8 x 11 10 10 8 | 1 b9 4 13 1 | 1 4 2 3 1 | 13b9sus4',
      '8 x 11 10 9 8 | 1 b9 4 b13 1 | 1 4 3 2 1 | 7b9b13sus4',
    ]],
  ],
};

/** Every shape stays within this many frets below its root, and above it. */
export const AROUND_ROOT = [4, 3] as const;
/** Frets the neck shows of a shape: nearly every one fits in this many. */
export const SHAPE_FRETS = 4;
/** The rest take one more. */
export const shapeFrets = ({ low, notes }: ChordShape): number => Math.max(SHAPE_FRETS, Math.max(...notes.map((n) => n.at)) - low + 1);

export interface ShapeNote {
  /** 1 = highest. */
  string: number;
  /** Frets from the root's. */
  at: number;
  /** Its interval from the root. */
  label: string;
  /** 1 to 4, or T for the thumb. Missing where the book has none. */
  finger?: string;
}

export interface ChordShape {
  /** Saved with every answer. */
  id: string;
  /** Where it is from: a pack, or the shapes only charts take. */
  pack: ChordPack | 'triad' | 'inversion' | 'chart';
  /** Which chord it is a shape of: its column in the pack. */
  type: string;
  /** Its place among that chord's shapes, from 1: the order they are learned in. */
  tier: number;
  /** As shown after the root: "maj7", "13". */
  quality: string;
  /** The interval in the bass, where the name says so. */
  bass?: string;
  /** Its lowest root's string, or where the root would be if it were played. */
  rootString: number;
  rootPlayed: boolean;
  /** Low string to high. */
  notes: ShapeNote[];
  /** The lowest fret it reaches, counted from the root's (0 or less). */
  low: number;
  /** Claude wrote it, and nobody has approved it yet: it is marked with aiShape. */
  unreviewed?: true;
}

function parse(pack: ChordShape['pack'], type: string, line: string, tier: number): ChordShape {
  const unreviewed = line.startsWith('* ');
  const [frets, intervals, fingers = '', extra = ''] = line.slice(unreviewed ? 2 : 0).split(' | ').map((s) => s.trim());
  const labels = intervals.split(' ');
  const hands = fingers.split(' ');
  const played = frets.split(' ').flatMap((f, i) => (f === 'x' ? [] : [{ string: 6 - i, fret: Number(f) }]));
  const unplayed = /^(\d):(\d+)$/.exec(extra);
  const root = unplayed ? { string: Number(unplayed[1]), fret: Number(unplayed[2]) } : played[labels.indexOf('1')];
  const notes = played.map(({ string, fret }, i) => ({ string, at: fret - root.fret, label: labels[i], ...(hands[i] && { finger: hands[i] }) }));
  return {
    id: `${pack} ${type} ${frets.replaceAll(' ', '-')}`,
    pack,
    type,
    tier,
    quality: extra && !unplayed && extra[0] !== '/' ? extra : type,
    ...(extra[0] === '/' && { bass: extra.slice(1) }),
    rootString: root.string,
    rootPlayed: !unplayed,
    notes,
    low: Math.min(0, ...notes.map((n) => n.at)),
    ...(unreviewed && { unreviewed }),
  };
}

/** A pack's chords, each with its shapes. */
export const PACK_CHORDS = Object.fromEntries(
  CHORD_PACKS.map((pack) => [pack, SHAPES[pack].map(([type, lines]) => ({ type, shapes: lines.map((l, i) => parse(pack, type, l, i + 1)) }))]),
) as Record<ChordPack, { type: string; shapes: ChordShape[] }[]>;

/** A pack's shapes in the order they are learned: the first of every chord, then the second of each. */
export const packShapes = (pack: ChordPack): ChordShape[] =>
  PACK_CHORDS[pack].flatMap((c) => c.shapes).sort((a, b) => a.tier - b.tier);

/** A shape somewhere on the neck. */
export interface Voicing {
  shape: ChordShape;
  root: string;
  /** The root's square, played or not. */
  rootFret: number;
  notes: { string: number; fret: number; midi: number; label: string }[];
}

export const chordName = ({ shape, root }: Voicing): string => root + shape.quality + (shape.bass ? `/${spellInterval(root, shape.bass)}` : '');

const pickOne = <T>(list: readonly T[], rng: () => number): T => list[Math.min(list.length - 1, Math.floor(rng() * list.length))];

/**
 * A shape on a root drawn at random: any of the chosen notes, or any chosen fret it
 * fits at without open strings (the lowest it does, if none). Where there is a
 * choice, the root is on another fret, or is another note, than the last one's.
 */
export function drawVoicing(
  shape: ChordShape,
  choice: RootChoice,
  tuning: readonly number[],
  last: Pick<Voicing, 'root' | 'rootFret'> | null = null,
  rng: () => number = Math.random,
): Voicing {
  const other = <T>(list: readonly T[], same: (x: T) => boolean) => {
    const some = list.filter((x) => !same(x));
    return some.length ? some : list;
  };
  const lowest = 1 - shape.low;
  const pcAt = (fret: number) => mod12(pitchAt(shape.rootString, fret, tuning));
  let root: string;
  let rootFret: number;
  if (choice.by === 'note') {
    root = pickOne(other(choice.roots, (r) => !!last && pitchClass(r) === pitchClass(last.root)), rng);
    rootFret = lowest;
    while (pcAt(rootFret) !== pitchClass(root)) rootFret++;
  } else {
    const fits = choice.frets.filter((f) => f >= lowest);
    rootFret = fits.length ? pickOne(other(fits, (f) => f === last?.rootFret), rng) : lowest;
    root = tonicName(pcAt(rootFret), /^(m(?!aj)|°)/.test(shape.quality));
  }
  return voicing(shape, root, rootFret, tuning);
}

export function voicing(shape: ChordShape, root: string, rootFret: number, tuning: readonly number[]): Voicing {
  const notes = shape.notes.map(({ string, at, label }) => {
    const fret = rootFret + at;
    return { string, fret, midi: pitchAt(string, fret, tuning), label };
  });
  return { shape, root, rootFret, notes };
}

/** The same chord 12 frets up, if the neck goes that far. */
export function octaveUp({ shape, root, rootFret, notes }: Voicing, tuning: readonly number[]): Voicing | null {
  return Math.max(...notes.map((n) => n.fret)) + 12 <= FRET_COUNT ? voicing(shape, root, rootFret + 12, tuning) : null;
}

/** A shape on its own, for a picture of it: as low on the neck as it goes, with any root. */
export const loneShape = (shape: ChordShape, tuning: readonly number[]): Voicing => voicing(shape, 'C', 1 - shape.low, tuning);

/** What a shape is called without a root: "13b9", "7/b7". */
export const shapeName = (s: ChordShape): string => s.quality + (s.bass ? `/${s.bass}` : '');

// ---- Shapes for charts only ------------------------------------------------

/** Triads, which the book leaves out: the full shapes, then the ones on three strings side by side. */
const TRIADS: [type: string, quality: string, shapes: string[]][] = [
  ['maj', '', [
    aiShape('8 10 10 9 8 8 | 1 5 1 3 5 1'),
    aiShape('x 3 5 5 5 x | 1 5 1 3'),
    aiShape('x 3 5 5 5 3 | 1 5 1 3 5'),
    aiShape('x x 10 12 13 12 | 1 5 1 3'),
    aiShape('x x 10 9 8 8 | 1 3 5 1'),
    aiShape('8 10 10 9 x x | 1 5 1 3'),
    aiShape('x 15 14 12 13 x | 1 3 5 1'),
    aiShape('x 15 14 12 13 12 | 1 3 5 1 3'),
    aiShape('8 7 5 5 x x | 1 3 5 1'),
    aiShape('8 7 5 5 5 x | 1 3 5 1 3'),
    aiShape('8 7 5 5 5 8 | 1 3 5 1 3 1'),
    aiShape('8 7 5 5 8 8 | 1 3 5 1 5 1'),
    '8 7 5 x x x | 1 3 5',
    '12 10 10 x x x | 3 5 1',
    '3 3 2 x x x | 5 1 3',
    'x 15 14 12 x x | 1 3 5',
    'x 7 5 5 x x | 3 5 1',
    'x 10 10 9 x x | 5 1 3',
    'x x 10 9 8 x | 1 3 5',
    'x x 14 12 13 x | 3 5 1',
    'x x 5 5 5 x | 5 1 3',
    'x x x 5 5 3 | 1 3 5',
    'x x x 9 8 8 | 3 5 1',
    'x x x 12 13 12 | 5 1 3',
  ]],
  ['m', 'm', [
    aiShape('8 10 10 8 8 8 | 1 5 1 b3 5 1'),
    aiShape('x 3 5 5 4 x | 1 5 1 b3'),
    aiShape('x 3 5 5 4 3 | 1 5 1 b3 5'),
    aiShape('x x 10 12 13 11 | 1 5 1 b3'),
    aiShape('x x 10 8 8 8 | 1 b3 5 1'),
    aiShape('8 10 10 8 x x | 1 5 1 b3'),
    aiShape('x 15 13 12 13 x | 1 b3 5 1'),
    '8 6 5 x x x | 1 b3 5',
    '11 10 10 x x x | b3 5 1',
    '3 3 1 x x x | 5 1 b3',
    'x 15 13 12 x x | 1 b3 5',
    'x 6 5 5 x x | b3 5 1',
    'x 10 10 8 x x | 5 1 b3',
    'x x 10 8 8 x | 1 b3 5',
    'x x 13 12 13 x | b3 5 1',
    'x x 5 5 4 x | 5 1 b3',
    'x x x 5 4 3 | 1 b3 5',
    'x x x 8 8 8 | b3 5 1',
    'x x x 12 13 11 | 5 1 b3',
  ]],
  ['dim', 'dim', [
    aiShape('x 3 4 5 4 x | 1 b5 1 b3'),
    aiShape('x x 10 11 13 11 | 1 b5 1 b3'),
    aiShape('8 9 10 8 x x | 1 b5 1 b3'),
    '8 6 4 x x x | 1 b3 b5',
    '11 9 10 x x x | b3 b5 1',
    '2 3 1 x x x | b5 1 b3',
    'x 15 13 11 x x | 1 b3 b5',
    'x 6 4 5 x x | b3 b5 1',
    'x 9 10 8 x x | b5 1 b3',
    'x x 10 8 7 x | 1 b3 b5',
    'x x 13 11 13 x | b3 b5 1',
    'x x 4 5 4 x | b5 1 b3',
    'x x x 5 4 2 | 1 b3 b5',
    'x x x 8 7 8 | b3 b5 1',
    'x x x 11 13 11 | b5 1 b3',
  ]],
  ['aug', 'aug', [
    aiShape('x 3 2 1 1 x | 1 3 #5 1'),
    aiShape('x x 10 9 9 8 | 1 3 #5 1'),
    aiShape('8 7 6 5 x x | 1 3 #5 1'),
    '8 7 6 x x x | 1 3 #5',
    '12 11 10 x x x | 3 #5 1',
    '4 3 2 x x x | #5 1 3',
    'x 3 2 1 x x | 1 3 #5',
    'x 7 6 5 x x | 3 #5 1',
    'x 11 10 9 x x | #5 1 3',
    'x x 10 9 9 x | 1 3 #5',
    'x x 2 1 1 x | 3 #5 1',
    'x x 6 5 5 x | #5 1 3',
    'x x x 5 5 4 | 1 3 #5',
    'x x x 9 9 8 | 3 #5 1',
    'x x x 13 13 12 | #5 1 3',
  ]],
  ['sus4', 'sus4', [
    aiShape('x 3 5 5 6 x | 1 5 1 4'),
    aiShape('x 3 5 5 6 3 | 1 5 1 4 5'),
    aiShape('8 10 10 10 8 8 | 1 5 1 4 5 1'),
    aiShape('x x 10 12 13 13 | 1 5 1 4'),
    aiShape('8 8 5 x x x | 1 4 5'),
    aiShape('13 10 10 x x x | 4 5 1'),
    aiShape('3 3 3 x x x | 5 1 4'),
    aiShape('x 15 15 12 x x | 1 4 5'),
    aiShape('x 8 5 5 x x | 4 5 1'),
    aiShape('x 10 10 10 x x | 5 1 4'),
    aiShape('x x 10 10 8 x | 1 4 5'),
    aiShape('x x 15 12 13 x | 4 5 1'),
    aiShape('x x 5 5 6 x | 5 1 4'),
    aiShape('x x x 5 6 3 | 1 4 5'),
    aiShape('x x x 10 8 8 | 4 5 1'),
    aiShape('x x x 12 13 13 | 5 1 4'),
  ]],
  ['sus2', 'sus2', [
    aiShape('x 3 5 5 3 x | 1 5 1 2'),
    aiShape('x 3 5 5 3 3 | 1 5 1 2 5'),
    aiShape('x x 10 12 13 10 | 1 5 1 2'),
  ]],
  ['5', '5', [
    aiShape('x 3 5 5 x x | 1 5 1'),
    aiShape('8 10 10 x x x | 1 5 1'),
    aiShape('x x 10 12 13 x | 1 5 1'),
    aiShape('x 3 5 x x x | 1 5'),
    aiShape('8 10 x x x x | 1 5'),
    aiShape('x x 10 12 x x | 1 5'),
  ]],
];

/**
 * Inversions of the basic chords that have every note once, on the same strings: each note
 * moved up to the chord's next one. The lowest note is the one in the bass.
 */
const INVERSIONS: [type: string, shapes: string[]][] = [
  ['maj7', [
    aiShape('12 x 10 12 12 x | 3 1 5 7'),
    aiShape('3 x 2 4 1 x | 5 3 7 1'),
    aiShape('7 x 5 5 5 x | 7 5 1 3'),
    aiShape('x 7 9 5 8 x | 3 7 1 5'),
    aiShape('x 10 10 9 12 x | 5 1 3 7'),
    aiShape('x 14 14 12 13 x | 7 3 5 1'),
    aiShape('x 7 x 5 8 7 | 3 1 5 7'),
    aiShape('x 10 x 9 12 8 | 5 3 7 1'),
    aiShape('x 14 x 12 13 12 | 7 5 1 3'),
    aiShape('x x 2 4 1 3 | 3 7 1 5'),
    aiShape('x x 5 5 5 7 | 5 1 3 7'),
    aiShape('x x 9 9 8 8 | 7 3 5 1'),
  ]],
  ['7', [
    aiShape('12 x 10 12 11 x | 3 1 5 b7'),
    aiShape('3 x 2 3 1 x | 5 3 b7 1'),
    aiShape('6 x 5 5 5 x | b7 5 1 3'),
    aiShape('x 7 8 5 8 x | 3 b7 1 5'),
    aiShape('x 10 10 9 11 x | 5 1 3 b7'),
    aiShape('x 13 14 12 13 x | b7 3 5 1'),
    aiShape('x 7 x 5 8 6 | 3 1 5 b7'),
    aiShape('x 10 x 9 11 8 | 5 3 b7 1'),
    aiShape('x 13 x 12 13 12 | b7 5 1 3'),
    aiShape('x x 2 3 1 3 | 3 b7 1 5'),
    aiShape('x x 5 5 5 6 | 5 1 3 b7'),
    aiShape('x x 8 9 8 8 | b7 3 5 1'),
  ]],
  ['m7', [
    aiShape('11 x 10 12 11 x | b3 1 5 b7'),
    aiShape('3 x 1 3 1 x | 5 b3 b7 1'),
    aiShape('6 x 5 5 4 x | b7 5 1 b3'),
    aiShape('x 6 8 5 8 x | b3 b7 1 5'),
    aiShape('x 10 10 8 11 x | 5 1 b3 b7'),
    aiShape('x 13 13 12 13 x | b7 b3 5 1'),
    aiShape('x 6 x 5 8 6 | b3 1 5 b7'),
    aiShape('x 10 x 8 11 8 | 5 b3 b7 1'),
    aiShape('x 13 x 12 13 11 | b7 5 1 b3'),
    aiShape('x x 1 3 1 3 | b3 b7 1 5'),
    aiShape('x x 5 5 4 6 | 5 1 b3 b7'),
    aiShape('x x 8 8 8 8 | b7 b3 5 1'),
  ]],
  ['m7b5', [
    aiShape('11 x 10 11 11 x | b3 1 b5 b7'),
    aiShape('2 x 1 3 1 x | b5 b3 b7 1'),
    aiShape('6 x 4 5 4 x | b7 b5 1 b3'),
    aiShape('x 6 8 5 7 x | b3 b7 1 b5'),
    aiShape('x 9 10 8 11 x | b5 1 b3 b7'),
    aiShape('x 13 13 11 13 x | b7 b3 b5 1'),
    aiShape('x 6 x 5 7 6 | b3 1 b5 b7'),
    aiShape('x 9 x 8 11 8 | b5 b3 b7 1'),
    aiShape('x 13 x 11 13 11 | b7 b5 1 b3'),
    aiShape('x x 1 3 1 2 | b3 b7 1 b5'),
    aiShape('x x 4 5 4 6 | b5 1 b3 b7'),
    aiShape('x x 8 8 7 8 | b7 b3 b5 1'),
  ]],
];

/** Chords that charts have and the book's packs don't. */
const EXTRAS: [type: string, shapes: string[]][] = [
  ['mb6', [
    aiShape('8 10 10 8 9 8 | 1 5 1 b3 b6 1'),
    aiShape('x 3 5 5 4 4 | 1 5 1 b3 b6'),
    aiShape('8 x 6 8 8 x | 1 b6 b3 5'),
    aiShape('x 3 x 1 4 3 | 1 b6 b3 5'),
    aiShape('x x 10 12 9 11 | 1 5 b6 b3'),
  ]],
  ['add9', [
    aiShape('8 7 5 7 x x | 1 3 5 9'),
    aiShape('x 15 14 12 15 x | 1 3 5 9'),
    aiShape('x x 10 9 8 10 | 1 3 5 9'),
    aiShape('8 x 10 9 8 10 | 1 1 3 5 9'),
  ]],
  ['m6/9', [
    aiShape('x 3 1 2 3 x | 1 b3 6 9'),
    aiShape('x x 10 8 10 10 | 1 b3 6 9'),
    aiShape('8 6 7 7 x x | 1 b3 6 9'),
    aiShape('8 x 7 8 8 10 | 1 6 b3 5 9'),
  ]],
  ['9#5', [
    aiShape('x 3 2 3 3 4 | 1 3 b7 9 #5'),
    aiShape('8 x 8 9 9 10 | 1 b7 3 #5 9'),
    aiShape('8 7 8 7 9 x | 1 3 b7 9 #5'),
  ]],
  ['7b5', [
    aiShape('x 3 4 3 5 x | 1 b5 b7 3'),
    aiShape('x 3 x 3 5 2 | 1 b7 3 b5'),
    aiShape('x x 10 11 11 12 | 1 b5 b7 3'),
  ]],
];

/** Shapes that count for a chart's chords, but that the Chords drill doesn't teach. */
export const CHART_SHAPES: readonly ChordShape[] = [
  ...TRIADS.flatMap(([type, quality, lines]) => lines.map((line, i) => ({ ...parse('triad', type, line, i + 1), quality }))),
  ...INVERSIONS.flatMap(([type, lines]) =>
    lines.map((line, i) => {
      const shape = parse('inversion', type, line, i + 1);
      return { ...shape, bass: shape.notes[0].label };
    }),
  ),
  ...EXTRAS.flatMap(([type, lines]) => lines.map((line, i) => parse('chart', type, line, i + 1))),
];

const BY_ID = new Map([...CHORD_PACKS.flatMap((p) => PACK_CHORDS[p].flatMap((c) => c.shapes)), ...CHART_SHAPES].map((s) => [s.id, s]));
/** Undefined for a shape the app doesn't have (any more). */
export const chordShape = (id: string): ChordShape | undefined => BY_ID.get(id);
