-- The dates a person last chose on the Reports overview, beside their layout
-- rather than in `settings`: a Hum from before them reads `settings` by its own
-- exact list and would refuse the row. Null is a layout saved without dates,
-- which opens on the last 30 days. Nothing saved is changed.
ALTER TABLE report_overview_view
  ADD COLUMN period jsonb CHECK (jsonb_typeof(period) = 'object');
