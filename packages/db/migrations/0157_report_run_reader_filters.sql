-- A run of a saved report with its reader's own unsaved filters keeps them, so
-- a handover can check it against the report as it is published now.
ALTER TABLE report_run
  ADD COLUMN IF NOT EXISTS reader_filters jsonb;

ALTER TABLE report_run DROP CONSTRAINT IF EXISTS report_run_reader_filters;
ALTER TABLE report_run
  ADD CONSTRAINT report_run_reader_filters
    CHECK (reader_filters IS NULL
           OR (jsonb_typeof(reader_filters) = 'object'
               AND report_id IS NOT NULL
               AND NOT published
               AND NOT editors_only));
