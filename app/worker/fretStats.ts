// The queries behind GET /api/fretboard/tallies and GET /api/fretboard/steps, on their own so a test can run them.

import { STATS_WINDOW } from '../shared/fretboard';
import type { TallyBy } from '../shared/types';

const NEWEST = `ROWS BETWEEN ${STATS_WINDOW - 1} PRECEDING AND CURRENT ROW`;
const AVG_MS = 'AVG(CASE WHEN interrupted = 0 THEN response_ms END)';
const ERROR_RATE = 'AVG(wrong_count > 0)';
const localDate = (at: string, tzOffsetMin: number) => `date((${at} - ${tzOffsetMin * 60_000}) / 1000, 'unixepoch')`;

/**
 * Each square's tries per box and local day (or session) in the range, and its
 * averages over its newest tries in that box by then, first try first: rows of
 * FretTally, with the box in columns. Each square played in a box before the
 * range also gets one row for all of that, with `inRange` 0.
 * fretTalliesFromRecords (shared/stats.ts) does the same for guests.
 * Binds: user id, instrument, start of the range (epoch ms).
 */
export function fretTalliesSql(by: TallyBy, tzOffsetMin: number): string {
  const square = 'string, fret, loString, hiString, loFret, hiFret';
  return `
    SELECT ${square}, inRange, ${localDate('firstAt', tzOffsetMin)} AS day,
           ${by === 'session' ? 'bucket' : 'NULL'} AS session, firstAt AS at, n, timed, sumMs, missed, avgMs, errorRate
    FROM (
      SELECT *,
             MIN(at) OVER bucketed AS firstAt,
             COUNT(*) OVER bucketed AS n,
             SUM(interrupted = 0) OVER bucketed AS timed,
             SUM(CASE WHEN interrupted = 0 THEN response_ms ELSE 0 END) OVER bucketed AS sumMs,
             SUM(wrong_count > 0) OVER bucketed AS missed,
             ${AVG_MS} OVER newest AS avgMs,
             ${ERROR_RATE} OVER newest AS errorRate,
             ROW_NUMBER() OVER (PARTITION BY ${square}, bucket ORDER BY at DESC, id DESC) AS from_end
      FROM (
        SELECT id, at, response_ms, interrupted, wrong_count, string_no AS string, fret,
               box_lo_string AS loString, box_hi_string AS hiString, box_lo_fret AS loFret, box_hi_fret AS hiFret,
               at >= ?3 AS inRange,
               CASE WHEN at >= ?3 THEN ${by === 'session' ? 'segment_id' : localDate('at', tzOffsetMin)} END AS bucket
        FROM attempts
        WHERE user_id = ?1 AND mode = 'fretboard' AND instrument = ?2 AND string_no IS NOT NULL AND fret IS NOT NULL
      )
      WINDOW bucketed AS (PARTITION BY ${square}, bucket),
             newest AS (PARTITION BY ${square} ORDER BY at, id ${NEWEST})
    ) WHERE from_end = 1 ORDER BY at`;
}

/**
 * Each square's rolling stats, in boxes of one size, at the end of every local
 * day (or session) it was played in, oldest first: rows of FretStep. With
 * `names`, also apart for each name it was asked as. fretStepsFromRecords
 * (shared/stats.ts) does the same for guests.
 * Binds: user id, instrument, start of the range (epoch ms), the size's frets and strings.
 */
export function fretStepsSql(by: TallyBy, tzOffsetMin: number, names: boolean): string {
  const steps = (named: boolean) => {
    const square = named ? 'string, fret, name' : 'string, fret';
    return `
    SELECT string, fret, ${named ? 'name' : 'NULL AS name'}, day, session, at, n, meanMs, errorRate FROM (
      SELECT string, fret, name, day, session, at,
             COUNT(*) OVER newest AS n,
             ${AVG_MS} OVER newest AS meanMs,
             ${ERROR_RATE} OVER newest AS errorRate,
             ROW_NUMBER() OVER (PARTITION BY ${square}, ${by === 'session' ? 'session' : 'day'} ORDER BY at DESC, id DESC) AS from_end
      FROM (
        SELECT id, at, response_ms, interrupted, wrong_count, string_no AS string, fret, root AS name,
               ${localDate('at', tzOffsetMin)} AS day, ${by === 'session' ? 'segment_id' : 'NULL'} AS session
        FROM attempts
        WHERE user_id = ?1 AND mode = 'fretboard' AND instrument = ?2 AND at >= ?3 AND string_no IS NOT NULL AND fret IS NOT NULL
          AND box_hi_fret - box_lo_fret + 1 = ?4 AND box_hi_string - box_lo_string + 1 = ?5
      )
      WINDOW newest AS (PARTITION BY ${square} ORDER BY at, id ${NEWEST})
    ) WHERE from_end = 1`;
  };
  return `${steps(false)}${names ? ` UNION ALL ${steps(true)}` : ''} ORDER BY at`;
}
