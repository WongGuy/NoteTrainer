// The queries behind GET /api/intervals and GET /api/intervals/steps, on their own so a test can run them.

import { STATS_WINDOW } from '../shared/fretboard';
import { INSTRUMENTS, type InstrumentId } from '../shared/instruments';
import type { TallyBy } from '../shared/types';

/** An answer's shape, as `strings` and `frets` (see Shape in shared/intervals.ts). */
function shapeColumns(instrument: InstrumentId): string {
  // Strings count from the highest; a tuning lists the lowest first.
  const open = (column: string) =>
    `CASE ${column} ${INSTRUMENTS[instrument].tuning.map((midi, i, t) => `WHEN ${t.length - i} THEN ${midi}`).join(' ')} END`;
  return `root_string - string_no AS strings,
    ${open('string_no')} + fret - (${open('root_string')} + root_fret) - 5 * (root_string - string_no) AS frets`;
}

const HAS_SHAPE = 'string_no IS NOT NULL AND fret IS NOT NULL AND root_string IS NOT NULL AND root_fret IS NOT NULL';

/**
 * The newest tries of each interval shape under each name (not the ones from Learn), for the weights
 * of the drill's bag. Binds: user id, instrument.
 */
export function shapeTriesSql(instrument: InstrumentId): string {
  return `
    SELECT interval, strings, frets, at, response_ms, interrupted, wrong_count FROM (
      SELECT *, ROW_NUMBER() OVER (PARTITION BY interval, strings, frets ORDER BY at DESC, id DESC) AS rn
      FROM (
        SELECT id, interval, at, response_ms, interrupted, wrong_count, ${shapeColumns(instrument)}
        FROM attempts
        WHERE user_id = ? AND mode = 'intervals' AND instrument = ? AND ${HAS_SHAPE}
      )
    ) WHERE rn <= ${STATS_WINDOW}`;
}

/**
 * Each interval shape's rolling stats at the end of every local day (or session)
 * it was played in, oldest first: rows of ShapeStep. shapeStepsFromRecords
 * (shared/stats.ts) does the same for guests. With `names`, apart for each
 * interval a shape was asked as.
 * Binds: user id, instrument, start of the range (epoch ms).
 */
export function shapeStepsSql(instrument: InstrumentId, names: boolean, by: TallyBy, tzOffsetMin: number): string {
  const bucket = by === 'session' ? 'session' : 'day';
  // Partitioning by the NULL name when not split changes nothing.
  const shape = 'strings, frets, name';
  return `
    SELECT ${shape}, day, session, at, total, n, meanMs, errorRate FROM (
      SELECT ${shape}, day, session, at,
             ROW_NUMBER() OVER (PARTITION BY ${shape} ORDER BY at, id) AS total,
             COUNT(*) OVER newest AS n,
             AVG(CASE WHEN interrupted = 0 THEN response_ms END) OVER newest AS meanMs,
             AVG(wrong_count > 0) OVER newest AS errorRate,
             ROW_NUMBER() OVER (PARTITION BY ${shape}, ${bucket} ORDER BY at DESC, id DESC) AS from_end
      FROM (
        SELECT id, at, response_ms, interrupted, wrong_count, ${names ? 'interval' : 'NULL'} AS name,
               ${shapeColumns(instrument)},
               date((at - ${tzOffsetMin * 60_000}) / 1000, 'unixepoch') AS day,
               ${by === 'session' ? 'segment_id' : 'NULL'} AS session
        FROM attempts
        WHERE user_id = ? AND mode = 'intervals' AND instrument = ? AND at >= ?
          AND ${HAS_SHAPE}
      )
      WINDOW newest AS (PARTITION BY ${shape} ORDER BY at, id ROWS BETWEEN ${STATS_WINDOW - 1} PRECEDING AND CURRENT ROW)
    ) WHERE from_end = 1 ORDER BY at`;
}
