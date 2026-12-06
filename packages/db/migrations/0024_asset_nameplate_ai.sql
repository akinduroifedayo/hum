-- A new asset from a nameplate photo (#178, AI rules 1, 4 and 6).
--
-- asset.nameplate_ai is the ledger an asset was added with: the reading it
-- names and, for each field Hum read or couldn't read, what became of it
-- (confirmed, edited, cleared, typed or left empty), worked out by the
-- server from its signed reading and the saved values. The ledger is set
-- only on create and never changes. Unconfirmed readings have no table.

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
  IF NEW.nameplate_ai IS DISTINCT FROM OLD.nameplate_ai THEN
    RAISE EXCEPTION 'asset_nameplate_ai_kept';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_asset_nameplate_ai BEFORE UPDATE ON asset
  FOR EACH ROW EXECUTE FUNCTION hum_asset_nameplate_ai();
