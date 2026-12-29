// An account's answers in one drill, as GET /api/answers sends them. The page works
// out every stat from these itself (stats.ts), as it does for a guest: the same in
// SQL reads each answer many times over, and D1 counts every row read.

import type { InstrumentId } from './instruments';
import type { AttemptRecord } from './types';

/** The drills whose stats the page works out itself. */
export const ANSWER_MODES = ['fretboard', 'intervals', 'chord-shapes'] as const;
export type AnswerMode = (typeof ANSWER_MODES)[number];

/** What an answer's stats are worked out from. */
export type Answer = Pick<
  AttemptRecord,
  | 'segmentId' | 'at' | 'root' | 'interval' | 'responseMs' | 'interrupted' | 'wrong'
  | 'mode' | 'instrument' | 'string' | 'fret' | 'box' | 'rootString' | 'rootFret' | 'shape' | 'shown' | 'picks'
> & {
  /** A chord's notes all came at once. Worked out from its `picks` where the answer has them. */
  strummed?: boolean;
};

/** One answer: at, session, response ms, interrupted, wrong notes, then its box (null: saved without one), its interval and root's square, or its chord shape, whether it was shown and whether it was strummed (missing: from a server before strums). */
type Common = [at: number, session: string, ms: number, interrupted: number, wrong: number[]];
type FretRow = [...Common, loString: number | null, hiString: number, loFret: number, hiFret: number];
type IntervalRow = [...Common, interval: string, rootString: number | null, rootFret: number | null];
type ChordRow = [...Common, shape: string, shown: number, strummed?: number];

export interface AnswersResponse {
  /** By the square played (a chord's: its root's) and the root's name. */
  groups: [string: number, fret: number, root: string, rows: (FretRow | IntervalRow | ChordRow)[]][];
}

/** The answers in a response, oldest first. */
export function readAnswers({ groups }: AnswersResponse, mode: AnswerMode, instrument: InstrumentId): Answer[] {
  return groups
    .flatMap(([string, fret, root, rows]) =>
      rows.map((row): Answer => {
        const [at, segmentId, responseMs, interrupted, wrong] = row;
        const answer = { at, segmentId, responseMs, interrupted: !!interrupted, wrong, mode, instrument, root, string, fret };
        if (mode === 'fretboard') {
          const [, , , , , loString, hiString, loFret, hiFret] = row as FretRow;
          return { ...answer, interval: '1', ...(loString != null && { box: { loString, hiString, loFret, hiFret } }) };
        }
        if (mode === 'chord-shapes') {
          const [, , , , , shape, shown, strummed] = row as ChordRow;
          return { ...answer, interval: '1', shape, shown: !!shown, strummed: !!strummed };
        }
        const [, , , , , interval, rootString, rootFret] = row as IntervalRow;
        return { ...answer, interval, ...(rootString != null && rootFret != null && { rootString, rootFret }) };
      }),
    )
    .sort((a, b) => a.at - b.at);
}
