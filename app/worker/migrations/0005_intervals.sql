-- Intervals drill: the square the root was shown on. string_no and fret hold the
-- square of the interval itself, the one to play. NULL for the other drills.

ALTER TABLE attempts ADD COLUMN root_string INTEGER;
ALTER TABLE attempts ADD COLUMN root_fret INTEGER;
