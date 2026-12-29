-- Part details follow the same refresh and Undo rules as assets (#1497, #1506).
ALTER TABLE import_batch_refresh
  DROP CONSTRAINT import_batch_refresh_kind_check,
  ADD CONSTRAINT import_batch_refresh_kind_check CHECK (kind IN ('location', 'asset', 'part'));

ALTER TABLE import_batch_missing
  DROP CONSTRAINT import_batch_missing_kind_check,
  ADD CONSTRAINT import_batch_missing_kind_check CHECK (kind IN ('location', 'asset', 'part'));
