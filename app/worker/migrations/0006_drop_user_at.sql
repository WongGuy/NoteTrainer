-- Nothing looks answers up by user and time alone any more: every query also
-- names the drill and instrument (attempts_user_mode_inst_at). Keeping this index
-- cost one of the four rows written per answer.

DROP INDEX attempts_user_at;
