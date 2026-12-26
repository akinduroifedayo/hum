-- One mapping per source and kind. NULL keeps 0166 batches readable.
ALTER TABLE import_batch ADD COLUMN sources jsonb CHECK (jsonb_typeof(sources) = 'array');
ALTER TABLE import_batch_row
  ADD COLUMN kind text CHECK (kind IN ('location', 'asset')),
  ADD COLUMN origins jsonb CHECK (jsonb_typeof(origins) = 'array');
