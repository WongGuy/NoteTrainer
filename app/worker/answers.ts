// The query behind GET /api/answers, on its own so a test can run it.

import type { AnswerMode } from '../shared/answers';

const EXTRA: Record<AnswerMode, string> = {
  fretboard: 'box_lo_string, box_hi_string, box_lo_fret, box_hi_fret',
  intervals: 'interval, root_string, root_fret',
  // Strummed: its notes, in the order played, are all as late as each other.
  'chord-shapes': "shape, shown, json_extract(picks, '$[0][1]') = json_extract(picks, '$[#-1][1]')",
};

/**
 * Every answer in a drill on one instrument, a row for each square and root name
 * with its answers as JSON (the rows of AnswersResponse). The groups follow the
 * index, so each answer is read once and nothing is sorted; the JSON is made here
 * as taking thousands of rows apart costs the Worker more time than it has.
 * A session needs only enough of its id to tell it from the user's others.
 * Binds: user id, instrument.
 */
export function answersSql(mode: AnswerMode): string {
  return `
    SELECT string_no, fret, root,
           json_group_array(json_array(at, substr(segment_id, 1, 13), round(response_ms, 1), interrupted, json(wrong), ${EXTRA[mode]})) AS list
    FROM attempts
    WHERE user_id = ? AND mode = '${mode}' AND instrument = ? AND string_no IS NOT NULL AND fret IS NOT NULL
    GROUP BY string_no, fret, root`;
}

export interface AnswersRow {
  string_no: number;
  fret: number;
  root: string;
  list: string;
}

/** The rows as an AnswersResponse, in JSON. */
export function answersJson(rows: AnswersRow[]): string {
  const groups = rows.map((r) => `[${r.string_no},${r.fret},${JSON.stringify(r.root)},${r.list}]`);
  return `{"groups":[${groups.join(',')}]}`;
}
