import { expect, it } from 'vitest';
import { ANSWER_MODES } from '../shared/answers';
import { answersSql } from '../worker/answers';
import { database } from './db';

const db = database();
const plan = (sql: string, ...binds: (string | number)[]) =>
  db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...binds).map((r) => String(r.detail)).join('\n');

// D1 bills every row read, and a sort or a whole-account scan reads each answer again.
it.each(ANSWER_MODES)('loads %s answers by index, each read once', (mode) => {
  expect(plan(answersSql(mode), 1, 'guitar')).toMatch(/^SEARCH attempts USING INDEX attempts_user_fret_cell \(user_id=\? AND mode=\? AND instrument=\? AND string_no>\?\)$/);
});

it('still finds a user to reset, and chord tones by time, by index', () => {
  expect(plan('DELETE FROM attempts WHERE user_id = ?', 1)).toMatch(/^SEARCH attempts USING .*\(user_id=\?\)$/);
  expect(plan("SELECT at FROM attempts WHERE user_id = ? AND mode = 'chords' AND instrument = ? AND at >= ? ORDER BY at", 1, 'guitar', 0)).toMatch(
    /^SEARCH attempts USING .*attempts_user_mode_inst_at /,
  );
});
