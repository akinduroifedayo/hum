-- #1502: a held reading is told of as recorded only when it is accepted (Event
-- rule 2). `recorded_owed` says so on the reading itself, written with it, since
-- events are deleted after 90 days. The reading's release decision settles it.
-- A reading held before this has null: an older Hum may have told of it already
-- and nothing kept says whether it did, so it is never told of as recorded.
ALTER TABLE meter_reading
  ADD COLUMN recorded_owed boolean CHECK (recorded_owed),
  ADD CHECK (recorded_owed IS NULL OR held);
