-- One owner-written receipt resolves a lost COMMIT reply. The app needs the
-- cutoff for import Undo, but must never be able to write a receipt.
CREATE TABLE restore_completion (
  restore_id uuid PRIMARY KEY,
  restored_at timestamptz NOT NULL,
  package_at timestamptz NOT NULL,
  package_version text NOT NULL,
  restored_sync_seq bigint NOT NULL,
  restored_audit_id bigint NOT NULL,
  undo_cutoff timestamptz NOT NULL
);
-- Also covers app roles granted blanket table privileges after migration.
ALTER TABLE restore_completion ENABLE ROW LEVEL SECURITY;
CREATE POLICY read_restore_completion ON restore_completion FOR SELECT USING (true);
