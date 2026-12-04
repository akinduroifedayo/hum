-- Undo after a web choice (#76, DESIGN.md #57): 10 seconds of unpaused
-- time, paused while the chooser's toast has hover or focus. undo_until is
-- when Hum stops taking the undo (null: resolved_at plus the trip grace);
-- undo_held_until is when the browser's hold lapses unless it renews it.
-- Hum moves undo_until by the held time on its own clock, so a hold the
-- browser abandons counts down again by itself. Neither writes an audit
-- entry on its own.
ALTER TABLE sync_conflict
  ADD COLUMN undo_until timestamptz,
  ADD COLUMN undo_held_until timestamptz,
  ADD CONSTRAINT sync_conflict_undo_settled CHECK (
    status = 'resolved' OR (undo_until IS NULL AND undo_held_until IS NULL));

CREATE OR REPLACE FUNCTION hum_quiet_columns(table_name text) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE table_name
    WHEN 'auth_session' THEN ARRAY['last_seen_at']
    WHEN 'sync_conflict' THEN ARRAY['undo_until', 'undo_held_until']
    ELSE ARRAY[]::text[]
  END
$$;
