-- A site's places (areas, lines, rooms) as a tree of any depth (Assets
-- rule 1). parent_id NULL means directly under the site.
CREATE TABLE location (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  parent_id uuid REFERENCES location (id),
  -- Match the whitespace and line terminators removed by JavaScript trim().
  name text NOT NULL CHECK (
    name = btrim(name,
      U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND length(name) BETWEEN 1 AND 200
  ),
  -- LOC-0001, LOC-0002, ... per site; only the server assigns it (Foundation
  -- rule 3), in hum_location_tree() below.
  code text NOT NULL,
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT ''
);
CREATE INDEX location_site_sync_idx ON location (site_id, sync_seq);
CREATE INDEX location_parent_idx ON location (parent_id);
CREATE UNIQUE INDEX location_site_code_idx ON location (site_id, code);

-- The tree's rules, for every writer (sites API, sync, conflict resolution).
-- The lock judges one site's writes one at a time across server processes,
-- so two moves that each look fine alone (A under B, B under A) can't both
-- land and form a cycle, and two creates can't take the same code.
CREATE FUNCTION hum_location_tree() RETURNS trigger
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
    SELECT coalesce(max(substring(l.code FROM '^LOC-([0-9]+)$')::numeric), 0) + 1
      INTO n FROM location l WHERE l.site_id = NEW.site_id;
    NEW.code := 'LOC-' || lpad(n::text, greatest(4, length(n::text)), '0');
  -- #73 lets a person edit the code; until then it never changes.
  ELSIF NEW.code IS DISTINCT FROM OLD.code THEN
    RAISE EXCEPTION 'location_code_fixed';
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

  -- #70 refuses removing a location that still holds assets here too.
  IF TG_OP = 'UPDATE' AND OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL
     AND EXISTS (SELECT 1 FROM location c
                 WHERE c.parent_id = NEW.id AND c.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'location_not_empty';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_location_tree BEFORE INSERT OR UPDATE ON location
  FOR EACH ROW EXECUTE FUNCTION hum_location_tree();

SELECT hum_attach_record_table('location');
