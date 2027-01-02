import { describe, expect, it } from 'vitest';
import { FIRST_SHAPES, LESSONS, TREE, TREE_SHAPES, chordChange, shapeChange, treeChord, unpicked } from '../shared/chordTree';
import { chordShape } from '../shared/chordShapes';
import { interval, mod12 } from '../shared/theory';
import { CELL_H, CELL_W, MAP_H, MAP_W, chordY, lessonX, linePoints } from '../web/src/lib/chordMap';

const shapes = TREE.flatMap((c) => c.shapes);

describe('chord tree', () => {
  it('has every chord once, with its shapes', () => {
    expect(TREE.length).toBe(48);
    expect(new Set(TREE.map((c) => c.id)).size).toBe(48);
    expect(new Set(TREE.map((c) => c.label)).size).toBe(48);
    expect(shapes.length).toBe(262);
    expect(TREE_SHAPES.length).toBe(257); // five go by two names
    expect(TREE_SHAPES.every((s) => chordShape(s.id) === s)).toBe(true);
    for (const c of TREE) expect(new Set(c.shapes.map((s) => s.shape.id)).size, c.id).toBe(c.shapes.length);
  });

  it('starts with triads of three notes', () => {
    const first = TREE.filter((c) => c.lesson === 0);
    expect(first.map((c) => c.id)).toEqual(['major', 'minor', 'diminished', 'augmented']);
    for (const c of first) {
      expect(c.shapes.length).toBe(12);
      expect(c.shapes.every((s) => s.notes.length === 3)).toBe(true);
    }
    expect(FIRST_SHAPES).toEqual(TREE[0].shapes.map((s) => s.shape.id));
  });

  it('follows the lessons: nothing grows from a chord taught after it', () => {
    expect(TREE.map((c) => c.lesson)).toEqual(TREE.map((c) => c.lesson).sort());
    expect(new Set(TREE.map((c) => c.lesson)).size).toBe(LESSONS.length);
    for (const c of TREE) {
      if (c.parent) expect(TREE.indexOf(c.parent), c.id).toBeLessThan(TREE.indexOf(c));
      else expect(c.id).toBe('major');
      for (const s of c.shapes) {
        for (const p of s.near) expect(TREE.indexOf(p.chord), s.shape.id).toBeLessThanOrEqual(TREE.indexOf(c));
        for (let p = s.parent, n = 0; p; p = p.parent) expect(n++).toBeLessThan(20);
      }
    }
  });

  it('calls every note the interval it is, among its chord\'s', () => {
    for (const s of shapes) {
      s.notes.forEach((n, i) => expect(mod12(interval(n.label).semitones)).toBe(mod12(interval(s.shape.notes[i].label).semitones)));
      if (!s.name) expect(s.chord.tones.split(' '), `${s.chord.id} ${s.shape.id}`).toEqual(expect.arrayContaining(s.notes.map((n) => n.label)));
    }
  });

  it('says what changes', () => {
    const change = (id: string) => chordChange(TREE.find((c) => c.id === id)!);
    expect([change('minor'), change('augmented'), change('6'), change('maj7'), change('9'), change('7b9'), change('add9'), change('major')])
      .toEqual(['3 → b3', '5 → #5', '+ 6', '6 → 7', '+ 9', '+ b9', '− 7', '']);
    for (const s of TREE.filter((c) => ['minor', 'diminished', 'augmented'].includes(c.id)).flatMap((c) => c.shapes)) {
      expect(shapeChange(s)).toBe(chordChange(s.chord));
      expect(s.change.notes).toBe(1);
    }
    expect(shapes.filter((s) => s.parent && s.change.notes > 2).length).toBeLessThanOrEqual(1);
  });

  it('goes on with what was played before shapes could be picked', () => {
    expect(unpicked(new Set())).toEqual(FIRST_SHAPES);
    // A beginner who has met three keeps the rest.
    expect(unpicked(new Set(FIRST_SHAPES.slice(0, 3)))).toEqual(FIRST_SHAPES);
    const old = ['basic 7 x-3-5-3-5-x', 'basic maj7 8-x-9-9-8-x'];
    expect([...unpicked(new Set([...old, 'gone']))].sort()).toEqual(old);
  });

  it('knows the chord of a shape', () => {
    expect(treeChord(TREE[1].shapes[0].shape.id)?.id).toBe('minor');
    expect(treeChord('altered 7b13 x-3-x-3-5-4')?.id).toBe('7b13');
    expect(treeChord('gone')).toBeUndefined();
  });
});

describe('chord map', () => {
  type Line = [x1: number, y1: number, x2: number, y2: number];
  const lines = TREE.filter((c) => c.parent).map((c) => {
    const p = linePoints(c);
    const parts = p.slice(1).map(([x, y], i): Line => [Math.min(x, p[i][0]), Math.min(y, p[i][1]), Math.max(x, p[i][0]), Math.max(y, p[i][1])]);
    return { c, p, parts };
  });
  const box = (c: (typeof TREE)[number]): Line => [lessonX(c.lesson), chordY(c.row), lessonX(c.lesson) + CELL_W, chordY(c.row) + CELL_H];
  const touch = (a: Line, b: Line) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

  it('gives every chord a place of its own, inside the map', () => {
    expect(new Set(TREE.map((c) => `${c.lesson} ${c.row}`)).size).toBe(TREE.length);
    for (const [x1, y1, x2, y2] of [...TREE.map(box), ...lines.flatMap((l) => l.parts)]) {
      expect(Math.min(x1, y1)).toBeGreaterThanOrEqual(0);
      expect(x2).toBeLessThanOrEqual(MAP_W);
      expect(y2).toBeLessThanOrEqual(MAP_H);
    }
  });

  it('draws lines straight, and behind no chord', () => {
    for (const { c, parts } of lines) {
      for (const part of parts) {
        expect(part[0] === part[2] || part[1] === part[3], c.id).toBe(true);
        for (const o of TREE) if (o !== c && o !== c.parent) expect(touch(part, box(o)), `${c.id} behind ${o.id}`).toBe(false);
      }
    }
  });

  it('crosses no two lines from different chords', () => {
    for (const a of lines) for (const b of lines) {
      if (a.c.parent === b.c.parent || a.c === b.c.parent || b.c === a.c.parent) continue;
      for (const p of a.parts) for (const q of b.parts) expect(touch(p, q), `${a.c.id} and ${b.c.id}`).toBe(false);
    }
  });
});
