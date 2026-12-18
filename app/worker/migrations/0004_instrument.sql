-- Bass: which instrument each record was played on. Rows from before this
-- migration are guitar.

ALTER TABLE segments ADD COLUMN instrument TEXT NOT NULL DEFAULT 'guitar';
ALTER TABLE attempts ADD COLUMN instrument TEXT NOT NULL DEFAULT 'guitar';

DROP INDEX attempts_user_mode_at;
CREATE INDEX attempts_user_mode_inst_at ON attempts(user_id, mode, instrument, at);

DROP INDEX attempts_user_fret_cell;
CREATE INDEX attempts_user_fret_cell ON attempts(user_id, mode, instrument, string_no, fret, root, at);
