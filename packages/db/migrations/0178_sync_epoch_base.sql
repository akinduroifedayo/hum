-- A transaction ID belongs to one PostgreSQL cluster. A restored row can carry
-- one far ahead of its new cluster's, and pull would send it again on every
-- sync. A new sync identity therefore records the last sync_seq given out so
-- far: a first download sends the rows up to it, and later pulls skip them.
-- 0 means none are skipped.
ALTER TABLE sync_epoch ADD COLUMN base_seq bigint NOT NULL DEFAULT 0;

CREATE FUNCTION hum_sync_epoch_base() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT CASE WHEN is_called THEN last_value ELSE last_value - 1 END
    INTO NEW.base_seq FROM hum_sync_seq;
  -- A write still open may hold a sync_seq at or below base_seq. Committed
  -- after a phone's first download, it would never reach that phone. Read
  -- after the sequence, so such a write shows here or has already ended.
  IF EXISTS (
    SELECT 1 FROM pg_locks l
    JOIN pg_class c ON c.oid = l.relation AND c.relkind = 'r'
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'sync_seq'
    WHERE l.database = (SELECT oid FROM pg_database WHERE datname = current_database())
      AND l.mode = 'RowExclusiveLock' AND l.granted
      AND l.pid IS DISTINCT FROM pg_backend_pid()
  ) THEN
    RAISE EXCEPTION 'Another connection is writing to this database. Stop Hum, then set the new sync identity again';
  END IF;
  RETURN NEW;
END;
$$;

-- Only for a new identity: phones keep their cursors under an unchanged one, and
-- a higher base_seq would skip rows they have not pulled yet.
CREATE TRIGGER hum_sync_epoch_base BEFORE UPDATE OF id ON sync_epoch
  FOR EACH ROW WHEN (NEW.id IS DISTINCT FROM OLD.id)
  EXECUTE FUNCTION hum_sync_epoch_base();
-- Also when a loader has turned ordinary triggers off for its session.
ALTER TABLE sync_epoch ENABLE ALWAYS TRIGGER hum_sync_epoch_base;
