-- An import can bring in spare parts (#1482).
ALTER TABLE import_batch
  DROP CONSTRAINT import_batch_kind_check,
  ADD CONSTRAINT import_batch_kind_check
    CHECK (kind IN ('location', 'asset', 'part'));
ALTER TABLE import_batch_row
  DROP CONSTRAINT import_batch_row_kind_check,
  ADD CONSTRAINT import_batch_row_kind_check
    CHECK (kind IN ('location', 'asset', 'part'));

-- The next part code, read from the end of an index as 0176 does for locations
-- and assets, so a large file doesn't read every part once per row. Codes come
-- out as before, and the function is 0095's with only the lookup changed.
CREATE INDEX part_org_code_number_idx ON part
  (organisation_id, (substring(code FROM '^PRT-([0-9]+)$')::numeric));

CREATE OR REPLACE FUNCTION hum_part_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  site_org uuid;
  n numeric;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.organisation_id IS DISTINCT FROM OLD.organisation_id
       OR NEW.site_id IS DISTINCT FROM OLD.site_id THEN
      RAISE EXCEPTION 'part_scope_fixed';
    END IF;
  END IF;

  IF NEW.site_id IS NOT NULL THEN
    SELECT s.organisation_id INTO site_org FROM site s WHERE s.id = NEW.site_id AND s.deleted_at IS NULL;
    IF NOT FOUND OR site_org IS DISTINCT FROM NEW.organisation_id THEN
      RAISE EXCEPTION 'part_site_other_organisation';
    END IF;
  END IF;

  IF TG_OP = 'INSERT' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('code:' || NEW.organisation_id::text || ':part', 0));
    SELECT coalesce((
      SELECT substring(p.code FROM '^PRT-([0-9]+)$')::numeric
      FROM part p
      WHERE p.organisation_id = NEW.organisation_id
        AND substring(p.code FROM '^PRT-([0-9]+)$')::numeric IS NOT NULL
      ORDER BY substring(p.code FROM '^PRT-([0-9]+)$')::numeric DESC LIMIT 1
    ), 0) + 1 INTO n;
    NEW.code := 'PRT-' || lpad(n::text, greatest(4, length(n::text)), '0');
  ELSIF NEW.code IS DISTINCT FROM OLD.code THEN
    IF NEW.code IS NULL OR length(NEW.code) NOT BETWEEN 1 AND 12
       OR NEW.code !~ '^[A-Z0-9]([A-Z0-9-]*[A-Z0-9])?$'
       OR NEW.code ~ '^(AST|LOC)-[0-9]+$' THEN
      RAISE EXCEPTION 'code_invalid';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(
      'code:' || NEW.organisation_id::text || ':' ||
      CASE WHEN NEW.code ~ '^PRT-[0-9]+$' THEN 'part' ELSE 'custom-part:' || NEW.code END, 0));
    IF EXISTS (SELECT 1 FROM part p
               WHERE p.organisation_id = NEW.organisation_id
                 AND p.code = NEW.code
                 AND p.id <> NEW.id) THEN
      RAISE EXCEPTION 'code_taken';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
