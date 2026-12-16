-- Fretboard answers: the box each note was played in, on the answer itself.
-- NULL for chord-tone answers. Older fretboard answers get it from their segment,
-- whose box never changes (a new box always starts a new segment).

ALTER TABLE attempts ADD COLUMN box_lo_string INTEGER;
ALTER TABLE attempts ADD COLUMN box_hi_string INTEGER;
ALTER TABLE attempts ADD COLUMN box_lo_fret INTEGER;
ALTER TABLE attempts ADD COLUMN box_hi_fret INTEGER;

UPDATE attempts SET
  box_lo_string = (SELECT json_extract(s.drill, '$.box.loString') FROM segments s WHERE s.user_id = attempts.user_id AND s.id = attempts.segment_id),
  box_hi_string = (SELECT json_extract(s.drill, '$.box.hiString') FROM segments s WHERE s.user_id = attempts.user_id AND s.id = attempts.segment_id),
  box_lo_fret = (SELECT json_extract(s.drill, '$.box.loFret') FROM segments s WHERE s.user_id = attempts.user_id AND s.id = attempts.segment_id),
  box_hi_fret = (SELECT json_extract(s.drill, '$.box.hiFret') FROM segments s WHERE s.user_id = attempts.user_id AND s.id = attempts.segment_id)
WHERE mode = 'fretboard';

-- The fretboard history reads the newest tries per square and per name asked.
CREATE INDEX attempts_user_fret_cell ON attempts(user_id, mode, string_no, fret, root, at);
