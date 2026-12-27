-- An import can bring in people (#1483). Undoing it keeps the ones invited since.
ALTER TABLE import_batch
  DROP CONSTRAINT import_batch_kind_check,
  ADD CONSTRAINT import_batch_kind_check
    CHECK (kind IN ('location', 'asset', 'part', 'person'));
ALTER TABLE import_batch_row
  DROP CONSTRAINT import_batch_row_kind_check,
  ADD CONSTRAINT import_batch_row_kind_check
    CHECK (kind IN ('location', 'asset', 'part', 'person'));
ALTER TABLE import_batch_kept
  DROP CONSTRAINT import_batch_kept_reason_check,
  ADD CONSTRAINT import_batch_kept_reason_check
    CHECK (reason IN ('retired', 'linked', 'invited'));
