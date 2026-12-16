-- Parts catalogue, storerooms, initially empty bins and bin placements (#1102, Parts 1–2, Sites 10).
-- A part is either shared across the organisation (site_id IS NULL) or local to one site.
-- A new bin starts empty. Placing a part in a bin creates one part_bin row starting at
-- 0 on hand, 0 reserved, 0 on order; available (on_hand - reserved) is always derived.
-- Later movement tickets own live stock updates.

-- Support nullable site_id on tables that carry both organisation_id and site_id (e.g. shared parts).
CREATE OR REPLACE FUNCTION hum_record_audit() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  after_row jsonb := to_jsonb(NEW);
  before_row jsonb;
  quiet text[] := hum_quiet_columns(TG_TABLE_NAME);
  secret text;
  act text;
  org uuid;
  site uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    act := 'create';
  ELSE
    before_row := to_jsonb(OLD);
    IF cardinality(quiet) > 0 AND NOT EXISTS (
      SELECT 1
      FROM jsonb_each(after_row) AS n
      JOIN jsonb_each(before_row) AS o USING (key)
      WHERE n.value IS DISTINCT FROM o.value
        AND n.key <> ALL (hum_system_columns())
        AND n.key <> ALL (quiet)
    ) THEN
      RETURN NULL;
    END IF;
    IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
      act := 'remove';
    ELSIF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL THEN
      act := 'restore';
    ELSE
      act := 'update';
    END IF;
  END IF;

  FOREACH secret IN ARRAY hum_redacted_columns(TG_TABLE_NAME) LOOP
    after_row := jsonb_set(after_row, ARRAY[secret], '"[redacted]"');
    IF before_row IS NOT NULL THEN
      before_row := jsonb_set(before_row, ARRAY[secret], '"[redacted]"');
    END IF;
  END LOOP;

  IF TG_TABLE_NAME = 'site' THEN
    site := NEW.id;
    org := (after_row ->> 'organisation_id')::uuid;
  ELSIF after_row ? 'site_id' AND (after_row ->> 'site_id') IS NOT NULL THEN
    site := (after_row ->> 'site_id')::uuid;
    SELECT s.organisation_id INTO org FROM site s WHERE s.id = site;
  ELSE
    org := (after_row ->> 'organisation_id')::uuid;
  END IF;

  INSERT INTO audit_entry (organisation_id, site_id, table_name, record_id, action,
                           before_value, after_value, sync_seq, created_at, created_by)
  VALUES (org, site, TG_TABLE_NAME, NEW.id, act, before_row, after_row,
          NEW.sync_seq, NEW.updated_at, NEW.updated_by);
  RETURN NULL;
END;
$$;

-- Allow printing QR labels for parts alongside assets and locations.
CREATE OR REPLACE FUNCTION hum_label_print_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  e jsonb;
  recorded jsonb := '[]'::jsonb;
  total integer := 0;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'label_print_fixed';
  END IF;
  FOR e IN SELECT value FROM jsonb_array_elements(NEW.entries) LOOP
    IF NOT coalesce(
         jsonb_typeof(e) = 'object'
         AND e ->> 'kind' IN ('asset', 'location', 'part')
         AND e ->> 'id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         AND jsonb_typeof(e -> 'copies') = 'number'
         AND (e ->> 'copies')::numeric BETWEEN 1 AND 99
         AND (e ->> 'copies')::numeric = trunc((e ->> 'copies')::numeric)
         AND jsonb_typeof(e -> 'name') = 'string'
         AND length(e ->> 'name') BETWEEN 1 AND 200
         AND jsonb_typeof(e -> 'code') IN ('string', 'null')
         AND length(coalesce(e ->> 'code', '')) <= 12,
       false) THEN
      RAISE EXCEPTION 'label_print_invalid';
    END IF;
    total := total + (e ->> 'copies')::integer;
    recorded := recorded || jsonb_build_array(jsonb_build_object(
      'kind', e -> 'kind', 'id', e -> 'id', 'copies', e -> 'copies', 'code', e -> 'code'
    ) || CASE WHEN e ->> 'code' IS NULL THEN '{}'::jsonb
      ELSE jsonb_build_object('name', e -> 'name') END);
  END LOOP;
  IF total IS DISTINCT FROM NEW.label_count THEN
    RAISE EXCEPTION 'label_print_invalid';
  END IF;
  NEW.entries := recorded;
  RETURN NEW;
END;
$$;

CREATE TABLE part (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisation (id),
  -- NULL = shared across the organisation; non-null = local to that site (Sites 10).
  site_id uuid REFERENCES site (id),
  code text NOT NULL DEFAULT '',
  name text NOT NULL CHECK (name = btrim(name) AND length(name) BETWEEN 1 AND 200),
  description text CHECK (
    description IS NULL
    OR (description = btrim(description) AND length(description) BETWEEN 1 AND 2000)
  ),
  manufacturer text CHECK (
    manufacturer IS NULL
    OR (manufacturer = btrim(manufacturer) AND length(manufacturer) BETWEEN 1 AND 200)
  ),
  manufacturer_part_number text CHECK (
    manufacturer_part_number IS NULL
    OR (manufacturer_part_number = btrim(manufacturer_part_number) AND length(manufacturer_part_number) BETWEEN 1 AND 120)
  ),
  stock_unit text NOT NULL CHECK (stock_unit = btrim(stock_unit) AND length(stock_unit) BETWEEN 1 AND 60),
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

CREATE UNIQUE INDEX part_org_code_idx ON part (organisation_id, code);
CREATE INDEX part_org_sync_idx ON part (organisation_id, sync_seq);
CREATE INDEX part_site_sync_idx ON part (site_id, sync_seq) WHERE site_id IS NOT NULL;

CREATE FUNCTION hum_part_rules() RETURNS trigger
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
    SELECT coalesce(max(substring(p.code FROM '^PRT-([0-9]+)$')::numeric), 0) + 1
      INTO n FROM part p WHERE p.organisation_id = NEW.organisation_id;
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

CREATE TRIGGER hum_a_part_rules BEFORE INSERT OR UPDATE ON part
  FOR EACH ROW EXECUTE FUNCTION hum_part_rules();
SELECT hum_attach_record_table('part');

CREATE TABLE storeroom (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  name text NOT NULL CHECK (name = btrim(name) AND length(name) BETWEEN 1 AND 200),
  description text CHECK (
    description IS NULL
    OR (description = btrim(description) AND length(description) BETWEEN 1 AND 1000)
  ),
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

CREATE INDEX storeroom_site_sync_idx ON storeroom (site_id, sync_seq);
CREATE UNIQUE INDEX storeroom_site_name_idx ON storeroom (site_id, lower(name)) WHERE deleted_at IS NULL;

CREATE FUNCTION hum_storeroom_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.site_id IS DISTINCT FROM OLD.site_id THEN
    RAISE EXCEPTION 'storeroom_site_fixed';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_storeroom_rules BEFORE INSERT OR UPDATE ON storeroom
  FOR EACH ROW EXECUTE FUNCTION hum_storeroom_rules();
SELECT hum_attach_record_table('storeroom');

CREATE TABLE storeroom_bin (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  storeroom_id uuid NOT NULL REFERENCES storeroom (id),
  name text NOT NULL CHECK (name = btrim(name) AND length(name) BETWEEN 1 AND 120),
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

CREATE INDEX storeroom_bin_site_sync_idx ON storeroom_bin (site_id, sync_seq);
CREATE INDEX storeroom_bin_storeroom_idx ON storeroom_bin (storeroom_id);
CREATE UNIQUE INDEX storeroom_bin_name_idx ON storeroom_bin (storeroom_id, lower(name)) WHERE deleted_at IS NULL;

CREATE FUNCTION hum_storeroom_bin_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  sr storeroom%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id IS DISTINCT FROM OLD.site_id
                           OR NEW.storeroom_id IS DISTINCT FROM OLD.storeroom_id) THEN
    RAISE EXCEPTION 'storeroom_bin_scope_fixed';
  END IF;
  SELECT * INTO sr FROM storeroom WHERE id = NEW.storeroom_id FOR SHARE;
  IF NOT FOUND OR (TG_OP = 'INSERT' AND sr.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'storeroom_missing';
  END IF;
  IF sr.site_id IS DISTINCT FROM NEW.site_id THEN
    RAISE EXCEPTION 'storeroom_other_site';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_storeroom_bin_rules BEFORE INSERT OR UPDATE ON storeroom_bin
  FOR EACH ROW EXECUTE FUNCTION hum_storeroom_bin_rules();
SELECT hum_attach_record_table('storeroom_bin');

CREATE TABLE part_bin (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  storeroom_id uuid NOT NULL REFERENCES storeroom (id),
  bin_id uuid NOT NULL REFERENCES storeroom_bin (id),
  part_id uuid NOT NULL REFERENCES part (id),
  -- Available is always derived as (on_hand - reserved).
  -- Later movement tickets own live updates to these figures.
  on_hand numeric(14, 3) NOT NULL DEFAULT 0,
  reserved numeric(14, 3) NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  on_order numeric(14, 3) NOT NULL DEFAULT 0 CHECK (on_order >= 0),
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

CREATE INDEX part_bin_site_sync_idx ON part_bin (site_id, sync_seq);
CREATE INDEX part_bin_part_site_idx ON part_bin (part_id, site_id);
CREATE UNIQUE INDEX part_bin_unique_active_idx ON part_bin (part_id, bin_id) WHERE deleted_at IS NULL;

CREATE FUNCTION hum_part_bin_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  b storeroom_bin%ROWTYPE;
  p part%ROWTYPE;
  site_org uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id IS DISTINCT FROM OLD.site_id
                           OR NEW.storeroom_id IS DISTINCT FROM OLD.storeroom_id
                           OR NEW.bin_id IS DISTINCT FROM OLD.bin_id
                           OR NEW.part_id IS DISTINCT FROM OLD.part_id) THEN
    RAISE EXCEPTION 'part_bin_scope_fixed';
  END IF;

  SELECT * INTO b FROM storeroom_bin WHERE id = NEW.bin_id FOR SHARE;
  IF NOT FOUND OR (TG_OP = 'INSERT' AND b.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'bin_missing';
  END IF;
  IF b.site_id IS DISTINCT FROM NEW.site_id OR b.storeroom_id IS DISTINCT FROM NEW.storeroom_id THEN
    RAISE EXCEPTION 'bin_other_site';
  END IF;

  SELECT s.organisation_id INTO site_org FROM site s WHERE s.id = NEW.site_id;
  SELECT * INTO p FROM part WHERE id = NEW.part_id FOR SHARE;
  IF NOT FOUND OR (TG_OP = 'INSERT' AND p.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'part_missing';
  END IF;
  IF p.organisation_id IS DISTINCT FROM site_org THEN
    RAISE EXCEPTION 'part_other_organisation';
  END IF;
  IF p.site_id IS NOT NULL AND p.site_id IS DISTINCT FROM NEW.site_id THEN
    RAISE EXCEPTION 'part_other_site';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_a_part_bin_rules BEFORE INSERT OR UPDATE ON part_bin
  FOR EACH ROW EXECUTE FUNCTION hum_part_bin_rules();
SELECT hum_attach_record_table('part_bin');
