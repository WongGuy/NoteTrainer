// A round's speed and accuracy for each thing it asked (a note, an interval, a kind of chord).

import { boxCells, isAllBox, spelledKey, type Cell, type FretBox, type HistoryNote } from '../../../shared/fretboard';
import { ROOTS, mod12, pitchClass } from '../../../shared/theory';

export interface Stats {
  /** From the mean answer time; null when every try was paused in the middle. */
  perMinute: number | null;
  /** Share of tries played right the first time, in whole percent. */
  accuracy: number;
}
export type NameStats = Stats & { name: string };

function stats(tries: readonly HistoryNote[]): Stats {
  const times = tries.filter((n) => !n.interrupted && n.ms != null).map((n) => n.ms!);
  const mean = times.reduce((s, ms) => s + ms, 0) / times.length;
  return {
    perMinute: mean > 0 ? Math.round(60_000 / mean) : null,
    accuracy: Math.round((100 * tries.filter((n) => !n.misses.length).length) / tries.length),
  };
}

/** Stats for each of `names` the round asked, in that order. */
export function statsByName(history: readonly HistoryNote[], names: readonly string[]): NameStats[] {
  return names.flatMap((name) => {
    const tries = history.filter((n) => n.done && n.name === name);
    return tries.length ? [{ name, ...stats(tries) }] : [];
  });
}

/** One square's stats under one name. */
export type SquareStats = Stats & {
  cell: Cell;
  /** Notes per minute before the round. */
  average: number | null;
};
export type NoteStats = NameStats & {
  /** The box holds the note on more than one square. */
  split: boolean;
  /** The squares it was played on, from the lowest (in the All box, the lowest string). */
  squares: SquareStats[];
};

/** Stats for each note a Fretboard round asked, up from C, and for each square it was played on. `averages` go by spelledKey. */
export function statsByNote(
  history: readonly HistoryNote[],
  box: FretBox,
  tuning: readonly number[],
  averages: Readonly<Record<string, number>>,
): NoteStats[] {
  const all = isAllBox(box, tuning);
  const cells = boxCells(box, tuning).sort((a, b) => (all ? b.string - a.string : a.midi - b.midi));
  return statsByName(history, ROOTS).map((note) => {
    const held = cells.filter((c) => mod12(c.midi) === pitchClass(note.name));
    const squares = held.flatMap((cell) => {
      const tries = history.filter((n) => n.done && n.name === note.name && n.square?.string === cell.string && n.square.fret === cell.fret);
      if (!tries.length) return [];
      return [{ cell, ...stats(tries), average: averages[spelledKey(cell.string, cell.fret, note.name)] ?? null }];
    });
    return { ...note, split: held.length > 1, squares };
  });
}
