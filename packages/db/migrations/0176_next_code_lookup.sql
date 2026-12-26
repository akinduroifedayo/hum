-- The next asset or location code, read from the end of an index instead of
-- from every record at the site (#1471). Codes come out as in 0015_labels.sql:
-- the site's highest number plus one, removed records included.
CREATE INDEX location_site_code_number_idx ON location
  (site_id, (substring(code FROM '^LOC-([0-9]+)$')::numeric));
CREATE INDEX asset_site_code_number_idx ON asset
  (site_id, (substring(code FROM '^AST-([0-9]+)$')::numeric));

-- Both functions are 0015_labels.sql's, with only the code lookup changed.
CREATE OR REPLACE FUNCTION hum_location_tree() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  parent location%ROWTYPE;
  ancestor uuid;
  n numeric;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('location:' || NEW.site_id::text, 0));

  IF TG_OP = 'UPDATE' AND NEW.site_id IS DISTINCT FROM OLD.site_id THEN
    RAISE EXCEPTION 'location_site_fixed';
  END IF;

  -- Any code sent with the insert is replaced: the server owns it.
  IF TG_OP = 'INSERT' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('code:' || NEW.site_id::text || ':location', 0));
    SELECT coalesce((
      SELECT substring(l.code FROM '^LOC-([0-9]+)$')::numeric
      FROM location l
      WHERE l.site_id = NEW.site_id
        AND substring(l.code FROM '^LOC-([0-9]+)$')::numeric IS NOT NULL
      ORDER BY substring(l.code FROM '^LOC-([0-9]+)$')::numeric DESC LIMIT 1
    ), 0) + 1 INTO n;
    NEW.code := 'LOC-' || lpad(n::text, greatest(4, length(n::text)), '0');
  ELSIF NEW.code IS DISTINCT FROM OLD.code THEN
    PERFORM hum_code_edit('location', NEW.site_id, NEW.id, NEW.code);
  END IF;

  IF NEW.parent_id IS NOT NULL AND NEW.deleted_at IS NULL THEN
    SELECT * INTO parent FROM location WHERE id = NEW.parent_id;
    IF NOT FOUND OR parent.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'location_parent_missing';
    END IF;
    IF parent.site_id <> NEW.site_id THEN
      RAISE EXCEPTION 'location_parent_other_site';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.parent_id IS DISTINCT FROM OLD.parent_id THEN
    ancestor := NEW.parent_id;
    WHILE ancestor IS NOT NULL LOOP
      IF ancestor = NEW.id THEN
        RAISE EXCEPTION 'location_cycle';
      END IF;
      SELECT l.parent_id INTO ancestor FROM location l WHERE l.id = ancestor;
    END LOOP;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL
     AND EXISTS (SELECT 1 FROM location c
                 WHERE c.parent_id = NEW.id AND c.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'location_not_empty';
  END IF;

  RETURN NEW;
END;
$$;
-- A plan kept from when the table was nearly empty scans the whole site.
-- CREATE OR REPLACE FUNCTION drops this setting: a later version repeats it.
ALTER FUNCTION hum_location_tree() SET plan_cache_mode = force_custom_plan;

CREATE OR REPLACE FUNCTION hum_asset_code() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  n numeric;
BEGIN
  -- hum_b_asset_place locks the location and parent before weighing the code.
  IF TG_OP = 'INSERT' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('code:' || NEW.site_id::text || ':asset', 0));
    SELECT coalesce((
      SELECT substring(a.code FROM '^AST-([0-9]+)$')::numeric
      FROM asset a
      WHERE a.site_id = NEW.site_id
        AND substring(a.code FROM '^AST-([0-9]+)$')::numeric IS NOT NULL
      ORDER BY substring(a.code FROM '^AST-([0-9]+)$')::numeric DESC LIMIT 1
    ), 0) + 1 INTO n;
    NEW.code := 'AST-' || lpad(n::text, greatest(4, length(n::text)), '0');
  ELSIF NEW.code IS DISTINCT FROM OLD.code THEN
    IF OLD.state = 'retired' THEN
      RAISE EXCEPTION 'asset_retired';
    END IF;
    PERFORM hum_code_edit('asset', NEW.site_id, NEW.id, NEW.code);
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION hum_asset_code() SET plan_cache_mode = force_custom_plan;
