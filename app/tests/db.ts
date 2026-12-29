import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { readAnswers, type Answer, type AnswerMode, type AnswersResponse } from '../shared/answers';
import type { InstrumentId } from '../shared/instruments';
import type { AttemptRecord } from '../shared/types';
import { answersJson, answersSql, type AnswersRow } from '../worker/answers';

/** An empty database with every migration applied. */
export function database(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  const migrations = new URL('../worker/migrations/', import.meta.url);
  for (const f of readdirSync(migrations).sort()) db.exec(readFileSync(new URL(f, migrations), 'utf8'));
  db.exec('PRAGMA foreign_keys = OFF');
  return db;
}

/** One user's answers, saved and then loaded as the page does. */
export function stored(records: AttemptRecord[], mode: AnswerMode, instrument: InstrumentId): Answer[] {
  const db = database();
  const add = db.prepare(
    `INSERT INTO attempts (user_id, id, segment_id, at, root, interval, target_pc, response_ms, interrupted, auto_paused, wrong, wrong_count,
       source, mode, string_no, fret, root_string, root_fret, box_lo_string, box_hi_string, box_lo_fret, box_hi_fret, instrument, shape, shown, picks)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, 0, ?, ?, 'helper', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const user of [1, 2])
    for (const a of records)
      add.run(
        user, a.id, a.segmentId, a.at, a.root, a.interval, a.responseMs, +a.interrupted, JSON.stringify(a.wrong), a.wrong.length,
        a.mode, a.string ?? null, a.fret ?? null, a.rootString ?? null, a.rootFret ?? null,
        a.box?.loString ?? null, a.box?.hiString ?? null, a.box?.loFret ?? null, a.box?.hiFret ?? null, a.instrument ?? 'guitar',
        a.shape ?? null, a.shown === undefined ? null : +a.shown, a.picks ? JSON.stringify(a.picks) : null,
      );
  const rows = db.prepare(answersSql(mode)).all(1, instrument) as unknown as AnswersRow[];
  return readAnswers(JSON.parse(answersJson(rows)) as AnswersResponse, mode, instrument);
}
