// The query behind GET /api/intervals/steps, on its own so a test can run it.

import { STATS_WINDOW } from '../shared/fretboard';
import { INSTRUMENTS, type InstrumentId } from '../shared/instruments';
import type { TallyBy } from '../shared/types';

/**
 * Each interval shape's rolling stats at the end of every local day (or session)
 * it was played in, oldest first: rows of ShapeStep. shapeStepsFromRecords
 * (shared/stats.ts) does the same for guests.
 * Binds: user id, instrument, start of the range (epoch ms).
 */
export function shapeStepsSql(instrument: InstrumentId, by: TallyBy, tzOffsetMin: number): string {
  // Strings count from the highest; a tuning lists the lowest first.
  const open = (column: string) =>
    `CASE ${column} ${INSTRUMENTS[instrument].tuning.map((midi, i, t) => `WHEN ${t.length - i} THEN ${midi}`).join(' ')} END`;
  const bucket = by === 'session' ? 'session' : 'day';
  return `
    SELECT strings, frets, day, session, at, total, n, meanMs, errorRate FROM (
      SELECT strings, frets, day, session, at,
             ROW_NUMBER() OVER (PARTITION BY strings, frets ORDER BY at, id) AS total,
             COUNT(*) OVER newest AS n,
             AVG(CASE WHEN interrupted = 0 THEN response_ms END) OVER newest AS meanMs,
             AVG(wrong_count > 0) OVER newest AS errorRate,
             ROW_NUMBER() OVER (PARTITION BY strings, frets, ${bucket} ORDER BY at DESC, id DESC) AS from_end
      FROM (
        SELECT id, at, response_ms, interrupted, wrong_count,
               root_string - string_no AS strings,
               ${open('string_no')} + fret - (${open('root_string')} + root_fret) - 5 * (root_string - string_no) AS frets,
               date((at - ${tzOffsetMin * 60_000}) / 1000, 'unixepoch') AS day,
               ${by === 'session' ? 'segment_id' : 'NULL'} AS session
        FROM attempts
        WHERE user_id = ? AND mode = 'intervals' AND instrument = ? AND at >= ?
          AND string_no IS NOT NULL AND fret IS NOT NULL AND root_string IS NOT NULL AND root_fret IS NOT NULL
      )
      WINDOW newest AS (PARTITION BY strings, frets ORDER BY at, id ROWS BETWEEN ${STATS_WINDOW - 1} PRECEDING AND CURRENT ROW)
    ) WHERE from_end = 1 ORDER BY at`;
}
