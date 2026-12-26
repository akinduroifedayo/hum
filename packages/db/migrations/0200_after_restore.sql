-- What a restore brought back switched off, until someone settles it (#1487,
-- Import, export and restore rules 8 and 31).
--
-- Only the restore writes these rows, as the database owner, after an older
-- package's remaining migrations have run. They are exported, so a package made
-- before everything is settled still says what is off. `kept` holds no secret:
-- the mail or AI settings to fill in again, or when the restore made an agent
-- read-only.
CREATE TABLE restore_off (
  kind text NOT NULL CHECK (kind IN ('agent', 'invitation', 'password', 'mail', 'ai')),
  -- The site for mail and AI, else the person or agent.
  record_id uuid NOT NULL,
  kept jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(kept) = 'object'),
  settled_at timestamptz,
  PRIMARY KEY (kind, record_id)
);
-- The app settles a row once. It never adds, changes or reopens one.
ALTER TABLE restore_off ENABLE ROW LEVEL SECURITY;
CREATE POLICY read_restore_off ON restore_off FOR SELECT USING (true);
CREATE POLICY settle_restore_off ON restore_off FOR UPDATE
  USING (settled_at IS NULL) WITH CHECK (settled_at IS NOT NULL);

ALTER TABLE restore_completion
  ADD COLUMN records bigint NOT NULL DEFAULT 0,
  ADD COLUMN files bigint NOT NULL DEFAULT 0,
  -- When an Admin closed the list of what is left.
  ADD COLUMN closed_at timestamptz;

-- The app can't write a receipt, so this is its one way to close the list.
-- False when `restore` isn't the restore this install came from.
CREATE FUNCTION hum_close_restored_list(restore uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE restore_completion SET closed_at = coalesce(closed_at, clock_timestamp())
  WHERE restore_id = restore;
  RETURN FOUND;
END;
$$;
