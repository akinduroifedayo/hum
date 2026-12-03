-- Assets in the trees (#70, Assets rule 1, Foundation rule 12): every asset
-- sits in a location, may sit under a parent asset (a component is a child
-- asset, the same row) and carries its nameplate. Parents and locations stay
-- where they were created until moves land (the asset states ticket), and a
-- Retired asset is read-only (Assets rule 3).

ALTER TABLE asset
  ADD COLUMN location_id uuid REFERENCES location (id),
  ADD COLUMN parent_id uuid REFERENCES asset (id),
  ADD COLUMN make text CHECK (
    make = btrim(make,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(make) BETWEEN 1 AND 200
  ),
  ADD COLUMN model text CHECK (
    model = btrim(model,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(model) BETWEEN 1 AND 200
  ),
  ADD COLUMN serial_number text CHECK (
    serial_number = btrim(serial_number,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(serial_number) BETWEEN 1 AND 200
  ),
  ADD COLUMN installed_on date;

-- Assets made before this migration had no place. Each site that has any
-- gets one location, "Unplaced assets", and they move into it; nothing is
-- deleted. The location trigger gives it the site's next code.
-- The update joins on the rows this insert made, never on a location a
-- person happened to name the same.
SELECT set_config('hum.actor', 'system:migration', true);
WITH made AS (
  INSERT INTO location (site_id, name, code)
  SELECT DISTINCT a.site_id, 'Unplaced assets', ''
  FROM asset a WHERE a.location_id IS NULL
  RETURNING id, site_id
)
UPDATE asset a SET location_id = made.id
FROM made WHERE made.site_id = a.site_id AND a.location_id IS NULL;

ALTER TABLE asset ALTER COLUMN location_id SET NOT NULL;

CREATE INDEX asset_location_idx ON asset (location_id);
CREATE INDEX asset_parent_idx ON asset (parent_id);

-- Where an asset sits, for every writer (assets API, sync, imports). A
-- create takes a share lock on its location and parent, so removing the
-- location or retiring the parent waits for it, and then sees it.
CREATE FUNCTION hum_asset_place() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  place location%ROWTYPE;
  parent asset%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.location_id IS DISTINCT FROM OLD.location_id
       OR NEW.parent_id IS DISTINCT FROM OLD.parent_id THEN
      RAISE EXCEPTION 'asset_place_fixed';
    END IF;
    IF OLD.state = 'retired'
       AND (NEW.name, NEW.make, NEW.model, NEW.serial_number, NEW.installed_on,
            NEW.asset_type_id, NEW.field_values, NEW.deleted_at)
           IS DISTINCT FROM
           (OLD.name, OLD.make, OLD.model, OLD.serial_number, OLD.installed_on,
            OLD.asset_type_id, OLD.field_values, OLD.deleted_at) THEN
      RAISE EXCEPTION 'asset_retired';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.state = 'retired' THEN
    RAISE EXCEPTION 'asset_created_retired';
  END IF;

  SELECT * INTO place FROM location WHERE id = NEW.location_id FOR SHARE;
  IF NOT FOUND OR place.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'asset_location_missing';
  END IF;
  IF place.site_id <> NEW.site_id THEN
    RAISE EXCEPTION 'asset_location_other_site';
  END IF;

  IF NEW.parent_id IS NOT NULL THEN
    SELECT * INTO parent FROM asset WHERE id = NEW.parent_id FOR SHARE;
    IF NOT FOUND OR parent.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'asset_parent_missing';
    END IF;
    IF parent.site_id <> NEW.site_id THEN
      RAISE EXCEPTION 'asset_parent_other_site';
    END IF;
    IF parent.location_id <> NEW.location_id THEN
      RAISE EXCEPTION 'asset_parent_other_location';
    END IF;
    IF parent.state = 'retired' THEN
      RAISE EXCEPTION 'asset_parent_retired';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_b_asset_place BEFORE INSERT OR UPDATE ON asset
  FOR EACH ROW EXECUTE FUNCTION hum_asset_place();

CREATE FUNCTION hum_location_holds_assets() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL
     AND EXISTS (SELECT 1 FROM asset a
                 WHERE a.location_id = NEW.id AND a.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'location_not_empty';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_b_location_holds_assets BEFORE UPDATE ON location
  FOR EACH ROW EXECUTE FUNCTION hum_location_holds_assets();
