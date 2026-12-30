-- install_id was a copy of sync_epoch.id, which signs requesters' links and
-- never leaves that table (#1494). A number from hum_sync_seq says the same: a
-- restore, or a copy given a new identity, records the last one given out as
-- base_seq, so every rule it brought is at or below it and reads as off.
ALTER TABLE automation_rule
  DROP COLUMN install_id,
  -- Taken when the rule is added and at each switch-on or resume, never by an
  -- edit, a reorder or a pause. 0 for a rule from before this file: off. No
  -- default from the sequence, which would also fill it for a restored row.
  ADD COLUMN state_seq bigint NOT NULL DEFAULT 0;
ALTER TABLE automation_rule ALTER COLUMN state_seq DROP DEFAULT;
