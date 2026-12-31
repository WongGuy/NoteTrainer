import { describe, expect, it } from 'vitest';
import { chordTones } from '../shared/chart';
import { CHART_SHAPES, CHORD_PACKS, chordShape, packShapes, shapeFrets } from '../shared/chordShapes';
import { nearest, playable, waysToPlay } from '../shared/chordWays';
import { STANDARD_TUNING } from '../shared/fretboard';
import { ROOTS, interval, mod12, pitchClass } from '../shared/theory';

/** Every chord iReal Pro has, as the app writes them, and the editor's own. */
const QUALITIES = (
  ' 2 add9 5 6 69 maj7 maj9 maj13 maj7#11 maj9#11 maj7#5 aug m m6 m69 mb6 m#5 m7 m9 m11 m7b5 m9b5 m(maj7) m(maj9) dim dim7 ' +
  '7 9 13 11 7#11 9#11 13#11 7b5 9b5 7#5 9#5 7b13 7b9 7#9 7alt 7b9b5 7b9#5 7b9#9 7b9#11 7b9b13 7#9b5 7#9#5 7#9#11 13b9 13#9 ' +
  'sus sus2 7sus 9sus 13sus 7b9sus 7susadd3 7b13sus'
).split(' ');
const ways = (root: string, quality: string) => waysToPlay({ root, quality }, STANDARD_TUNING).list;
/** On a C root, as in the shapes. */
const inC = (quality: string) => ways('C', quality).map((v) => STANDARD_TUNING.map((open, i) => v.notes.find((n) => n.string === 6 - i)?.fret ?? 'x').join(' '));

describe('shapes for charts only', () => {
  it.each(CHART_SHAPES.map((s) => [s.id, s] as const))('%s: its notes are the intervals it says, within reach', (_, s) => {
    const root = pitchClass('C');
    const v = ways('C', { maj: '', sus4: 'sus' }[s.type] ?? s.type).find((w) => w.shape.id === s.id)!;
    expect(v.notes.map((n) => mod12(n.midi - root))).toEqual(s.notes.map((n) => mod12(interval(n.label).semitones)));
    expect(new Set(v.notes.map((n) => n.midi)).size).toBe(s.notes.length);
    expect(shapeFrets(s)).toBeLessThanOrEqual(5);
    expect(chordShape(s.id)).toBe(s);
  });

  it('are none twice, nor in a pack', () => {
    const line = (s: (typeof CHART_SHAPES)[number]) => `${s.type} ${s.notes.map((n) => `${n.string}:${n.at}`).join(' ')}`;
    const all = [...CHART_SHAPES, ...CHORD_PACKS.flatMap(packShapes).filter((s) => s.pack === 'basic')].map(line);
    expect(new Set(all).size).toBe(all.length);
    expect(CHART_SHAPES.filter((s) => s.pack === 'inversion')).toHaveLength(48);
  });

  // The book's own diagrams, for each kind of voicing.
  it.each([
    ['maj7', ['x 7 9 5 8 x', 'x 10 10 9 12 x', 'x 14 14 12 13 x', 'x x 2 4 1 3', '12 x 10 12 12 x', '7 x 5 5 5 x', 'x 10 x 9 12 8']],
    ['m7b5', ['x 6 8 5 7 x', 'x x 8 8 7 8', '2 x 1 3 1 x', 'x 13 x 11 13 11']],
  ])('has the inversions of the book: %s', (quality, shapes) => {
    expect(inC(quality)).toEqual(expect.arrayContaining(shapes));
  });
});

describe('ways to play a chord', () => {
  it.each(QUALITIES)('has some for %s, all in it, no more than the detector takes', (quality) => {
    expect(playable(quality)).toBe(true);
    for (const root of ROOTS) {
      const { list, sounds } = waysToPlay({ root, quality }, STANDARD_TUNING);
      expect(list.length).toBeGreaterThan(0);
      expect(sounds.length).toBeLessThanOrEqual(64);
      expect(sounds.every((s) => s.length <= 6 && s.every((m) => m >= 40 && m <= 87))).toBe(true);
      const tones = new Set(chordTones(quality)!.map((t) => mod12(pitchClass(root) + interval(t.interval).semitones)));
      const simpler = list.some((v) => v.notes.some((n) => !tones.has(mod12(n.midi))));
      // An alt chord's 5th and 9th are the player's choice.
      expect(simpler, root).toBe(/alt/.test(quality));
      for (const v of list) {
        expect(v.notes.map((n) => mod12(n.midi - pitchClass(root)))).toEqual(v.notes.map((n) => mod12(interval(n.label).semitones)));
        expect(v.notes.every((n) => n.fret >= 0 && n.fret <= 17)).toBe(true);
        expect(mod12(STANDARD_TUNING[6 - v.shape.rootString] + v.rootFret)).toBe(pitchClass(root));
      }
    }
  });

  it('holds shapes of its own, as inversions, as another chord, and open', () => {
    expect(inC('7')).toEqual(expect.arrayContaining(['8 x 8 9 8 x', '8 7 8 x x x', 'x 7 8 5 8 x']));
    expect(inC('6')).toEqual(expect.arrayContaining(['8 x 7 9 8 x', 'x 12 14 12 13 x', '5 x 5 5 5 x'])); // the last two an Am7
    expect(inC('')).toEqual(expect.arrayContaining(['x 3 2 0 1 0', '8 10 10 9 8 8', 'x x x 5 5 3']));
    // Not without the notes that make it one.
    expect(inC('7')).not.toContain('x 3 5 5 5 x');
    expect(inC('9')).not.toContain('8 x 8 9 8 x');
    expect(inC('7b9')).not.toContain('8 x 8 9 8 x');
  });

  it('names the notes as the chord does', () => {
    const v = ways('C', '7#5').find((w) => w.shape.id === 'altered 7b13 x-3-x-3-5-4')!;
    expect(v.notes.map((n) => n.label)).toEqual(['1', 'b7', '3', '#5']);
  });

  it('suggests a shape with its root in the bass near the last one, off the open strings', () => {
    for (const quality of QUALITIES) {
      const first = nearest(ways('E', quality), null);
      expect(first.notes.every((n) => n.fret > 0)).toBe(true);
    }
    const last = nearest(ways('C', 'm7'), null);
    const next = nearest(ways('F', '7'), last);
    expect(Math.abs(next.notes[0].fret - last.notes[0].fret)).toBeLessThanOrEqual(5);
  });
});
