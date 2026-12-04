-- Undo on a late entry's decision (#77, Foundation rule 14): a Supervisor's
-- Accept or Reject is held for the Undo time before it is final. While
-- undo_until is set on a decided late entry the decision is pending: Hum
-- has written nothing to the record, the first decision still stands
-- against any other, and only its maker may undo it, which opens the entry
-- again. Once Hum's clock passes undo_until, Hum finalizes it once: an
-- accepted entry is applied as its author's change, then undo_until and
-- undo_held_until are cleared (quiet columns, so no audit entry of their
-- own). Decisions made before this migration have no undo_until and stay
-- final.
ALTER TABLE sync_conflict
  DROP CONSTRAINT sync_conflict_route_shape,
  ADD CONSTRAINT sync_conflict_route_shape CHECK (
    CASE route
      WHEN 'conflict_inbox' THEN
        field IS NOT NULL AND base_value IS NOT NULL AND server_value IS NOT NULL
        AND client_value IS NOT NULL AND base_field_version IS NOT NULL
        AND server_field_version IS NOT NULL AND server_updated_by IS NOT NULL
        AND late_reason IS NULL AND late_at IS NULL AND late_was IS NULL
        AND reject_reason IS NULL
        AND (resolution IS NULL OR resolution IN ('device', 'server', 'corrected'))
      ELSE
        field IS NULL AND base_value IS NULL AND server_value IS NULL
        AND client_value IS NULL AND base_field_version IS NULL
        AND server_field_version IS NULL AND server_updated_by IS NULL
        AND late_reason IS NOT NULL AND late_at IS NOT NULL
        AND (resolution IS NULL OR resolution IN ('accepted', 'noted', 'rejected'))
        AND coalesce(resolution = 'rejected', false) = (reject_reason IS NOT NULL)
    END);

-- The decisions waiting to be finalized, found on every sync and inbox read.
CREATE INDEX sync_conflict_review_pending ON sync_conflict (undo_until)
  WHERE route = 'review_queue' AND undo_until IS NOT NULL;
