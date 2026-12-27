-- Importing again refreshes what nobody changed (#1497; Import rules 3 and 14 to 17).

-- For each kind of record in this import, the earlier imports whose source it
-- continues. An empty list is a source of its own. NULL is an import from
-- before this, whose source is known by its columns alone.
ALTER TABLE import_batch
  ADD COLUMN continues jsonb CHECK (jsonb_typeof(continues) = 'object');

ALTER TABLE import_batch_row
  DROP CONSTRAINT import_batch_row_result_check,
  ADD CONSTRAINT import_batch_row_result_check CHECK (result IN
    ('new', 'refreshed', 'no_change', 'skipped', 'left_out', 'error'));

-- Each record a batch refreshed, as it was just before: what undoing the
-- refresh puts back. A kind that a later import refreshes adds its name here.
CREATE TABLE import_batch_refresh (
  site_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  record_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('location', 'asset')),
  -- Only the details the refresh changed. A link is the id it had, and a
  -- blank is null. Empty when the refresh only brought the record back.
  before jsonb NOT NULL CHECK (jsonb_typeof(before) = 'object'),
  -- When an earlier undo hid it; null for one in everyday lists.
  undone_at timestamptz,
  -- Who had last edited it since the import before. Only a hidden record can
  -- have an edit: any other one is skipped.
  edited_by text,
  edited_at timestamptz,
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor(),
  PRIMARY KEY (batch_id, record_id),
  FOREIGN KEY (batch_id, site_id) REFERENCES import_batch (id, site_id),
  CHECK (undone_at IS NOT NULL OR before <> '{}'::jsonb),
  CHECK ((edited_by IS NULL) = (edited_at IS NULL)),
  CHECK (undone_at IS NOT NULL OR edited_by IS NULL)
);

-- Each record of the same source that the files didn't hold. It is left alone.
CREATE TABLE import_batch_missing (
  site_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  record_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('location', 'asset')),
  source_id text NOT NULL,
  name text NOT NULL,
  -- An earlier undo had kept it, out of everyday lists.
  hidden boolean NOT NULL,
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor(),
  PRIMARY KEY (batch_id, record_id),
  FOREIGN KEY (batch_id, site_id) REFERENCES import_batch (id, site_id)
);

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['import_batch_refresh', 'import_batch_missing'] LOOP
    EXECUTE format('CREATE TRIGGER hum_add_only_stamp BEFORE INSERT ON %I
      FOR EACH ROW EXECUTE FUNCTION hum_add_only_stamp()', tbl);
    EXECUTE format('CREATE TRIGGER hum_add_only_no_change BEFORE UPDATE OR DELETE ON %I
      FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change()', tbl);
    EXECUTE format('CREATE TRIGGER hum_add_only_no_truncate BEFORE TRUNCATE ON %I
      FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change()', tbl);
  END LOOP;
END;
$$;

-- 0011_asset_lifecycle.sql's function with one change: a Retired asset stays
-- read-only for everyone, but an import may refresh its details and its place.
-- A re-import brings back one that an undo kept, with the newer file's values.
CREATE OR REPLACE FUNCTION hum_asset_place() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  place location%ROWTYPE;
  parent asset%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.state = 'retired' THEN
      IF NEW.deleted_at IS DISTINCT FROM OLD.deleted_at
         OR NEW.state NOT IN ('retired', 'in_storage') THEN
        RAISE EXCEPTION 'asset_retired';
      END IF;
      IF current_setting('hum.source', true) IS DISTINCT FROM 'import' THEN
        IF (NEW.name, NEW.make, NEW.model, NEW.serial_number, NEW.installed_on,
            NEW.asset_type_id, NEW.field_values)
           IS DISTINCT FROM
           (OLD.name, OLD.make, OLD.model, OLD.serial_number, OLD.installed_on,
            OLD.asset_type_id, OLD.field_values)
           OR NEW.parent_id IS DISTINCT FROM OLD.parent_id THEN
          RAISE EXCEPTION 'asset_retired';
        END IF;
        -- A Retired asset only travels with the parent it sits under, and is
        -- restored where it is.
        IF NEW.location_id IS DISTINCT FROM OLD.location_id
           AND (NEW.parent_id IS NULL OR NEW.state <> 'retired') THEN
          RAISE EXCEPTION 'asset_retired';
        END IF;
      END IF;
    END IF;

    IF NEW.location_id IS DISTINCT FROM OLD.location_id THEN
      SELECT * INTO place FROM location WHERE id = NEW.location_id FOR SHARE;
      IF NOT FOUND OR place.deleted_at IS NOT NULL THEN
        RAISE EXCEPTION 'asset_location_missing';
      END IF;
      IF place.site_id <> NEW.site_id THEN
        RAISE EXCEPTION 'asset_location_other_site';
      END IF;
    END IF;

    IF NEW.parent_id IS DISTINCT FROM OLD.parent_id AND NEW.parent_id IS NOT NULL THEN
      IF NEW.parent_id = NEW.id THEN
        RAISE EXCEPTION 'asset_move_cycle';
      END IF;
      SELECT * INTO parent FROM asset WHERE id = NEW.parent_id FOR SHARE;
      IF NOT FOUND OR parent.deleted_at IS NOT NULL THEN
        RAISE EXCEPTION 'asset_parent_missing';
      END IF;
      IF parent.site_id <> NEW.site_id THEN
        RAISE EXCEPTION 'asset_parent_other_site';
      END IF;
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
