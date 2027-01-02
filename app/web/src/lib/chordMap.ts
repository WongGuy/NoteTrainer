// Where the chord tree's chords and lines go on the map. Lines run straight between the
// columns and along free rows, so none passes behind a chord or crosses another
// (tests/chordTree.test.ts).

import { LESSONS, TREE, type TreeChord } from '../../../shared/chordTree';

/** The chords as the map shows them: column by column, each from the top. */
export const MAP_ORDER: readonly TreeChord[] = [...TREE].sort((a, b) => a.lesson - b.lesson || a.row - b.row);

export const CELL_W = 104;
export const CELL_H = 44;
const PITCH_X = 132;
const PITCH_Y = 52;
/** Room on the left for the one line that goes around its column. */
const LEFT = 16;
/** The lessons' names. */
const TOP = 42;
const BEND = 7;

export const MAP_W = LEFT + (LESSONS.length - 1) * PITCH_X + CELL_W + 2;
export const MAP_H = TOP + Math.max(...TREE.map((c) => c.row)) * PITCH_Y + CELL_H + 2;

export const lessonX = (lesson: number): number => LEFT + lesson * PITCH_X;
export const chordY = (row: number): number => TOP + row * PITCH_Y;

type Point = [x: number, y: number];

/** The corners of a chord's line, from its parent. */
export function linePoints(c: TreeChord): Point[] {
  const p = c.parent!;
  const mid = (row: number) => chordY(row) + CELL_H / 2;
  const x = lessonX(c.lesson);
  if (p.lesson === c.lesson) {
    const between = TREE.some((o) => o.lesson === c.lesson && (o.row - p.row) * (o.row - c.row) < 0);
    if (between) return [[x, mid(p.row)], [x - 10, mid(p.row)], [x - 10, mid(c.row)], [x, mid(c.row)]];
    const down = c.row > p.row;
    return [[x + CELL_W / 2, chordY(p.row) + (down ? CELL_H : 0)], [x + CELL_W / 2, chordY(c.row) + (down ? 0 : CELL_H)]];
  }
  /** The middle of the gap before a column. */
  const gap = (lesson: number) => lessonX(lesson) - (PITCH_X - CELL_W) / 2;
  const out: Point[] = [[lessonX(p.lesson) + CELL_W, mid(p.row)]];
  const lane = c.lane ?? p.row;
  if (lane !== p.row) out.push([gap(p.lesson + 1), mid(p.row)], [gap(p.lesson + 1), mid(lane)]);
  if (lane !== c.row) out.push([gap(c.lesson), mid(lane)], [gap(c.lesson), mid(c.row)]);
  out.push([x, mid(c.row)]);
  return out;
}

/** An SVG path through the points, its corners rounded. */
export function linePath(points: readonly Point[]): string {
  return points
    .map(([x, y], i) => {
      if (!i) return `M${x} ${y}`;
      const next = points[i + 1];
      if (!next) return `L${x} ${y}`;
      const [px, py] = points[i - 1];
      const r = Math.min(BEND, Math.hypot(x - px, y - py) / 2, Math.hypot(next[0] - x, next[1] - y) / 2);
      return `L${x - Math.sign(x - px) * r} ${y - Math.sign(y - py) * r}Q${x} ${y} ${x + Math.sign(next[0] - x) * r} ${y + Math.sign(next[1] - y) * r}`;
    })
    .join('');
}
