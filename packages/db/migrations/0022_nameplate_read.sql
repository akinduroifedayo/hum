-- A new asset from a nameplate photo (#178, AI rules 1, 4 and 6).
--
-- nameplate_read keeps what Hum read from one photo, parsed: the fields it
-- read (in the asset's stored form, numbered for the photo's boxes), the
-- fields it couldn't read and why, and plate text no field holds. It never
-- holds the photo. It is add-only: a reading is what Hum answered then.
--
-- asset.nameplate_ai is the ledger an asset was added with: the reading it
-- names and, for each field Hum read or couldn't read, what became of it
-- (confirmed, edited, cleared, typed or left empty), worked out by the
-- server from the reading and the saved values, never sent by a client. It
-- is set only on create, only from the actor's own reading at the asset's
-- site, and never changes.

CREATE TABLE nameplate_read (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  result jsonb NOT NULL CHECK (
    jsonb_typeof(result) = 'object'
    AND result ->> 'outcome' IN ('read', 'unreadable')
  ),
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor()
);
CREATE INDEX nameplate_read_site_sync_idx ON nameplate_read (site_id, sync_seq);
CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON nameplate_read
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON nameplate_read
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON nameplate_read
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp();

ALTER TABLE asset ADD COLUMN nameplate_ai jsonb CHECK (
  nameplate_ai IS NULL OR (
    jsonb_typeof(nameplate_ai) = 'object'
    AND jsonb_typeof(nameplate_ai -> 'reading_id') = 'string'
    AND jsonb_typeof(nameplate_ai -> 'fields') = 'array'
  )
);

CREATE FUNCTION hum_asset_nameplate_ai() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.nameplate_ai IS DISTINCT FROM OLD.nameplate_ai THEN
      RAISE EXCEPTION 'asset_nameplate_ai_kept';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.nameplate_ai IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM nameplate_read r
    WHERE r.id::text = NEW.nameplate_ai ->> 'reading_id'
      AND r.site_id = NEW.site_id
      AND r.created_by = hum_current_actor()
  ) THEN
    RAISE EXCEPTION 'nameplate_read_not_found';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_asset_nameplate_ai BEFORE INSERT OR UPDATE ON asset
  FOR EACH ROW EXECUTE FUNCTION hum_asset_nameplate_ai();
