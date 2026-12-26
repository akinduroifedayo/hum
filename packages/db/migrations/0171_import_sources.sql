-- One mapping per source and kind. NULL keeps 0166 batches readable.
ALTER TABLE import_batch ADD COLUMN sources jsonb CHECK (jsonb_typeof(sources) = 'array');
ALTER TABLE import_batch_row
  ADD COLUMN kind text CHECK (kind IN ('location', 'asset')),
  ADD COLUMN origins jsonb CHECK (jsonb_typeof(origins) = 'array');

ALTER TABLE import_batch_row
  DROP CONSTRAINT import_batch_row_result_check,
  DROP CONSTRAINT import_batch_row_check,
  ADD CONSTRAINT import_batch_row_result_check
    CHECK (result IN ('new', 'no_change', 'skipped', 'left_out', 'error')),
  ADD CONSTRAINT import_batch_row_record_check CHECK (
    CASE WHEN result = 'left_out' THEN record_id IS NULL
         ELSE result = 'error' OR record_id IS NOT NULL END
  );
