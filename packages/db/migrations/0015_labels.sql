-- Codes a person edits, and the QR labels a person prints (Foundation rule 3, #73).

-- An edited code: 1 to 12 letters, digits and inner hyphens, upper case,
-- unique among the site's assets and locations together (removed ones keep
-- theirs). It can't look like the other kind's server code (LOC-0012 on an
-- asset, AST-0304 on a location), so the server's next code never collides.
-- Only hand-entered codes that can appear on either kind share a lock.
-- An automatic code's own namespace shares a lock with edits to that pattern.
CREATE FUNCTION hum_code_edit(record_kind text, record_site uuid, record_id uuid, new_code text)
RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF new_code IS NULL OR length(new_code) NOT BETWEEN 1 AND 12
     OR new_code !~ '^[A-Z0-9]([A-Z0-9-]*[A-Z0-9])?$'
     OR (record_kind = 'asset' AND new_code ~ '^LOC-[0-9]+$')
     OR (record_kind = 'location' AND new_code ~ '^AST-[0-9]+$') THEN
    RAISE EXCEPTION 'code_invalid';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(
    'code:' || record_site::text || ':' ||
    CASE WHEN new_code ~ '^AST-[0-9]+$' THEN 'asset'
         WHEN new_code ~ '^LOC-[0-9]+$' THEN 'location'
         ELSE 'custom:' || new_code END, 0));
  IF EXISTS (SELECT 1 FROM asset a
             WHERE a.site_id = record_site AND a.code = new_code AND (record_kind <> 'asset' OR a.id <> record_id))
     OR EXISTS (SELECT 1 FROM location l
                WHERE l.site_id = record_site AND l.code = new_code AND (record_kind <> 'location' OR l.id <> record_id)) THEN
    RAISE EXCEPTION 'code_taken';
  END IF;
END;
$$;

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
    SELECT coalesce(max(substring(l.code FROM '^LOC-([0-9]+)$')::numeric), 0) + 1
      INTO n FROM location l WHERE l.site_id = NEW.site_id;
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

CREATE OR REPLACE FUNCTION hum_asset_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  t asset_type%ROWTYPE;
  saved record;
  field jsonb;
  site_org uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.site_id IS DISTINCT FROM OLD.site_id THEN
    RAISE EXCEPTION 'asset_site_fixed';
  END IF;

  IF TG_OP = 'INSERT' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('asset:' || NEW.site_id::text, 0));
  END IF;

  IF NEW.asset_type_id IS NULL THEN
    IF NEW.field_values <> '{}'::jsonb THEN
      RAISE EXCEPTION 'asset_value_unknown_field';
    END IF;
    RETURN NEW;
  END IF;

  SELECT * INTO t FROM asset_type WHERE id = NEW.asset_type_id FOR SHARE;
  SELECT s.organisation_id INTO site_org FROM site s WHERE s.id = NEW.site_id;
  IF t.organisation_id IS DISTINCT FROM site_org THEN
    RAISE EXCEPTION 'asset_type_other_organisation';
  END IF;
  IF t.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL
     AND (TG_OP = 'INSERT' OR NEW.asset_type_id IS DISTINCT FROM OLD.asset_type_id
          OR OLD.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'asset_type_archived';
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.asset_type_id = OLD.asset_type_id THEN
    NEW.field_values := coalesce((
      SELECT jsonb_object_agg(f ->> 'id', OLD.field_values -> (f ->> 'id'))
      FROM jsonb_array_elements(t.fields) AS f
      WHERE f ->> 'removedAt' IS NOT NULL AND OLD.field_values ? (f ->> 'id')
    ), '{}'::jsonb) || NEW.field_values;
  END IF;

  FOR saved IN SELECT key, value FROM jsonb_each(NEW.field_values) LOOP
    IF TG_OP = 'UPDATE' AND NEW.asset_type_id = OLD.asset_type_id
       AND OLD.field_values -> saved.key = saved.value THEN
      CONTINUE;
    END IF;
    field := NULL;
    SELECT f INTO field FROM jsonb_array_elements(t.fields) AS f
      WHERE f ->> 'id' = saved.key;
    IF field IS NULL THEN
      RAISE EXCEPTION 'asset_value_unknown_field';
    END IF;
    IF field ->> 'removedAt' IS NOT NULL THEN
      RAISE EXCEPTION 'asset_value_field_removed';
    END IF;
    IF NOT coalesce(CASE field ->> 'kind'
         WHEN 'text' THEN jsonb_typeof(saved.value) = 'string'
           AND btrim(saved.value #>> '{}') <> ''
           AND length(saved.value #>> '{}') <= 1000
         WHEN 'number' THEN jsonb_typeof(saved.value) = 'number'
         WHEN 'boolean' THEN jsonb_typeof(saved.value) = 'boolean'
         WHEN 'date' THEN jsonb_typeof(saved.value) = 'string'
           AND hum_is_date(saved.value #>> '{}')
         WHEN 'choice' THEN jsonb_typeof(saved.value) = 'string'
           AND EXISTS (SELECT 1 FROM jsonb_array_elements(field -> 'options') AS o
                       WHERE o ->> 'id' = saved.value #>> '{}'
                         AND o ->> 'removedAt' IS NULL)
       END, false) THEN
      RAISE EXCEPTION 'asset_value_invalid';
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

CREATE FUNCTION hum_asset_code() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  n numeric;
BEGIN
  -- hum_b_asset_place locks the location and parent before weighing the code.
  IF TG_OP = 'INSERT' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('code:' || NEW.site_id::text || ':asset', 0));
    SELECT coalesce(max(substring(a.code FROM '^AST-([0-9]+)$')::numeric), 0) + 1
      INTO n FROM asset a WHERE a.site_id = NEW.site_id;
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

CREATE TRIGGER hum_c_asset_code BEFORE INSERT OR UPDATE ON asset
  FOR EACH ROW EXECUTE FUNCTION hum_asset_code();

-- One row per time a person handed a label PDF to the print dialog, a
-- download or the share sheet: never proof a printer printed it. The web's
-- rows come from the print route; a phone's come through sync, so a print
-- made with no signal is recorded once it uploads, and a resent one applies
-- once. Its creation is the audit entry; it never changes after.
CREATE TABLE label_print (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  handoff text NOT NULL CHECK (handoff IN ('print', 'download', 'share')),
  size text NOT NULL CHECK (size IN ('small', 'standard', 'sheet')),
  stock text NOT NULL CHECK (stock IN ('avery_5163', 'avery_l7173')),
  cut_guides boolean NOT NULL,
  label_count integer NOT NULL CHECK (label_count BETWEEN 1 AND 5000),
  -- Coded records retain their code and name as printed. A queued record's
  -- name stays on the phone that created it.
  entries jsonb NOT NULL CHECK (
    jsonb_typeof(entries) = 'array' AND jsonb_array_length(entries) BETWEEN 1 AND 2000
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
CREATE INDEX label_print_site_sync_idx ON label_print (site_id, sync_seq);

CREATE FUNCTION hum_label_print_rules() RETURNS trigger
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
         AND e ->> 'kind' IN ('asset', 'location')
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

CREATE TRIGGER hum_a_label_print_rules BEFORE INSERT OR UPDATE ON label_print
  FOR EACH ROW EXECUTE FUNCTION hum_label_print_rules();

SELECT hum_attach_record_table('label_print');
