-- The Chords drill: an answer is a whole chord. string_no and fret are its root's square.

-- Which shape (ChordShape's id in shared/chordShapes.ts), and whether it had to be shown.
ALTER TABLE attempts ADD COLUMN shape TEXT;
ALTER TABLE attempts ADD COLUMN shown INTEGER;
-- Each note as it was played: JSON [[string, ms since the chord came up], ...].
ALTER TABLE attempts ADD COLUMN picks TEXT;
