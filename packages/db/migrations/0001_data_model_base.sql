-- Data model base (#59): the shared machinery every Hum table uses, and the
-- first two tables, organisation and site.
--
-- Every record table carries:
--   scope:  site_id (site tables) or organisation_id (organisation-wide tables)
--   sync:   version, field_versions, sync_seq, deleted_at
--   audit:  created_at, created_by, updated_at, updated_by
-- and three triggers, attached by hum_attach_record_table():
--   hum_record_stamp  stamps the sync and audit fields on every insert/update
--   hum_record_audit  writes one audit_entry row per change (before and after)
--   hum_record_no_delete / hum_record_no_truncate  refuse hard deletes
--
-- The actor ("who") comes from the transaction setting hum.actor. A write
-- without it is refused, so there is no way to change a record without an
-- audit entry. Set it with withActor() in packages/db/src/records.ts.

CREATE SEQUENCE hum_sync_seq AS bigint;

CREATE FUNCTION hum_current_actor() RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE
  actor text := nullif(current_setting('hum.actor', true), '');
BEGIN
  IF actor IS NULL THEN
    RAISE EXCEPTION 'hum.actor is not set: record changes must go through withActor()'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN actor;
END;
$$;

-- Columns the system owns. They are never counted as a field change.
CREATE FUNCTION hum_system_columns() RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY['version', 'field_versions', 'sync_seq', 'created_at',
               'created_by', 'updated_at', 'updated_by']
$$;

CREATE FUNCTION hum_record_stamp() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  stamp timestamptz := clock_timestamp();
  versions jsonb;
  field record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.version := 1;
    NEW.field_versions := '{}'::jsonb;
    NEW.created_at := stamp;
    NEW.created_by := actor;
  ELSE
    -- Identity, scope and creation stamps never change after insert.
    IF NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION '%.id cannot change', TG_TABLE_NAME;
    END IF;
    NEW.created_at := OLD.created_at;
    NEW.created_by := OLD.created_by;
    NEW.version := OLD.version + 1;
    versions := coalesce(OLD.field_versions, '{}'::jsonb);
    FOR field IN
      SELECT n.key
      FROM jsonb_each(to_jsonb(NEW)) AS n
      JOIN jsonb_each(to_jsonb(OLD)) AS o USING (key)
      WHERE n.value IS DISTINCT FROM o.value
        AND n.key <> ALL (hum_system_columns())
    LOOP
      versions := versions || jsonb_build_object(field.key, NEW.version);
    END LOOP;
    NEW.field_versions := versions;
  END IF;
  NEW.sync_seq := nextval('hum_sync_seq');
  NEW.updated_at := stamp;
  NEW.updated_by := actor;
  RETURN NEW;
END;
$$;

CREATE FUNCTION hum_record_no_delete() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% records are never hard-deleted: use removeRecord(), which sets deleted_at', TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END;
$$;

-- The audit trail (Roles rule 9): who, when, value before and after.
-- Add-only: rows are inserted by hum_record_audit and never changed.
CREATE TABLE audit_entry (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organisation_id uuid NOT NULL,
  site_id uuid,
  table_name text NOT NULL,
  record_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('create', 'update', 'remove', 'restore')),
  before_value jsonb,
  after_value jsonb NOT NULL,
  sync_seq bigint NOT NULL,
  created_at timestamptz NOT NULL,
  created_by text NOT NULL
);
CREATE INDEX audit_entry_record_idx ON audit_entry (table_name, record_id, id);
CREATE INDEX audit_entry_site_idx ON audit_entry (site_id, id);
CREATE INDEX audit_entry_organisation_idx ON audit_entry (organisation_id, id);

CREATE FUNCTION hum_add_only_no_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is add-only: rows are never changed or deleted', TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON audit_entry
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON audit_entry
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();

CREATE FUNCTION hum_record_audit() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  after_row jsonb := to_jsonb(NEW);
  before_row jsonb;
  act text;
  org uuid;
  site uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    act := 'create';
  ELSE
    before_row := to_jsonb(OLD);
    IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
      act := 'remove';
    ELSIF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL THEN
      act := 'restore';
    ELSE
      act := 'update';
    END IF;
  END IF;

  IF after_row ? 'site_id' THEN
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

-- Gives a record table its triggers. Every new record table's migration
-- calls this; the schema contract check fails a table that skips it.
CREATE FUNCTION hum_attach_record_table(target regclass) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('CREATE TRIGGER hum_record_stamp BEFORE INSERT OR UPDATE ON %s
                  FOR EACH ROW EXECUTE FUNCTION hum_record_stamp()', target);
  EXECUTE format('CREATE TRIGGER hum_record_audit AFTER INSERT OR UPDATE ON %s
                  FOR EACH ROW EXECUTE FUNCTION hum_record_audit()', target);
  EXECUTE format('CREATE TRIGGER hum_record_no_delete BEFORE DELETE ON %s
                  FOR EACH ROW EXECUTE FUNCTION hum_record_no_delete()', target);
  EXECUTE format('CREATE TRIGGER hum_record_no_truncate BEFORE TRUNCATE ON %s
                  FOR EACH STATEMENT EXECUTE FUNCTION hum_record_no_delete()', target);
END;
$$;

-- The company using Hum. Organisation-wide, so it carries the organisation
-- (itself) in place of a site.
CREATE TABLE organisation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL,
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT organisation_scopes_itself CHECK (organisation_id = id),
  CONSTRAINT organisation_scope_fk FOREIGN KEY (organisation_id)
    REFERENCES organisation (id) DEFERRABLE INITIALLY DEFERRED
);

CREATE FUNCTION hum_organisation_scope() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.organisation_id := NEW.id;
  RETURN NEW;
END;
$$;
-- Runs before hum_record_stamp (triggers fire in name order).
CREATE TRIGGER hum_a_organisation_scope BEFORE INSERT OR UPDATE ON organisation
  FOR EACH ROW EXECUTE FUNCTION hum_organisation_scope();

SELECT hum_attach_record_table('organisation');

-- True for an IANA time zone name Postgres knows, such as Europe/Berlin.
CREATE FUNCTION hum_is_time_zone(name text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM pg_timezone_names WHERE pg_timezone_names.name = $1)
$$;

CREATE FUNCTION hum_site_checks() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT hum_is_time_zone(NEW.time_zone) THEN
    RAISE EXCEPTION 'site.time_zone "%" is not a known time zone', NEW.time_zone
      USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.organisation_id IS DISTINCT FROM OLD.organisation_id THEN
    RAISE EXCEPTION 'a site cannot move to another organisation';
  END IF;
  RETURN NEW;
END;
$$;

-- One plant or facility (Sites rule 10): its own time zone and currency.
-- A site belongs to the organisation, so it carries the organisation.
CREATE TABLE site (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisation (id),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  time_zone text NOT NULL,
  currency char(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  UNIQUE (organisation_id, id)
);
CREATE INDEX site_organisation_idx ON site (organisation_id);

CREATE TRIGGER hum_a_site_checks BEFORE INSERT OR UPDATE ON site
  FOR EACH ROW EXECUTE FUNCTION hum_site_checks();

SELECT hum_attach_record_table('site');

CREATE INDEX organisation_sync_idx ON organisation (sync_seq);
CREATE INDEX site_sync_idx ON site (sync_seq);
