-- Fretboard drill: which drill each record comes from, and where a fretboard
-- answer was played. Rows from before this migration are chord-tone answers.

ALTER TABLE segments ADD COLUMN mode TEXT NOT NULL DEFAULT 'chords';

ALTER TABLE attempts ADD COLUMN mode TEXT NOT NULL DEFAULT 'chords';
-- MIDI note of the correct pick (NULL for rows from before this migration).
ALTER TABLE attempts ADD COLUMN midi INTEGER;
-- Fretboard answers: string (1 = highest) and fret.
ALTER TABLE attempts ADD COLUMN string_no INTEGER;
ALTER TABLE attempts ADD COLUMN fret INTEGER;

CREATE INDEX attempts_user_mode_at ON attempts(user_id, mode, at);
