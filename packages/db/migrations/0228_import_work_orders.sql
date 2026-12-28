-- Work orders in the guided import (#1489): its report can list them, and its
-- undo can say a Cancelled one stayed (Import rule 2).
ALTER TABLE import_batch
  DROP CONSTRAINT import_batch_kind_check,
  ADD CONSTRAINT import_batch_kind_check
    CHECK (kind IN ('location', 'asset', 'part', 'person', 'work_order'));
ALTER TABLE import_batch_row
  DROP CONSTRAINT import_batch_row_kind_check,
  ADD CONSTRAINT import_batch_row_kind_check
    CHECK (kind IN ('location', 'asset', 'part', 'person', 'work_order'));
ALTER TABLE import_batch_kept
  DROP CONSTRAINT import_batch_kept_reason_check,
  ADD CONSTRAINT import_batch_kept_reason_check
    CHECK (reason IN ('retired', 'linked', 'invited', 'cancelled'));
