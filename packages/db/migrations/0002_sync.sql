-- Sync (#63): the tables and stamps the sync layer in packages/sync needs.
--
-- sync_txid: sync_seq is taken when a row is written, not when it commits, so
-- a pull can see seq 101 before seq 100 commits. Every row also records the
-- transaction that wrote it, and a pull resumes from the oldest transaction
-- that was still running when it last read (see apps/server/src/sync.ts).
--
-- site_member: who belongs to which site. Pull and push are filtered by it.
-- sync_change: every change a device sent, applied or not. Add-only.
-- sync_conflict: one row per clashing field edit, keeping both values.

ALTER TABLE organisation ADD COLUMN sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id();
ALTER TABLE site ADD COLUMN sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id();
ALTER TABLE audit_entry ADD COLUMN sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id();

CREATE OR REPLACE FUNCTION hum_system_columns() RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY['version', 'field_versions', 'sync_seq', 'sync_txid', 'created_at',
               'created_by', 'updated_at', 'updated_by']
$$;

CREATE OR REPLACE FUNCTION hum_record_stamp() RETURNS trigger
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
  NEW.sync_txid := pg_current_xact_id();
  NEW.updated_at := stamp;
  NEW.updated_by := actor;
  RETURN NEW;
END;
$$;

CREATE TABLE site_member (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  person_id text NOT NULL CHECK (length(btrim(person_id)) > 0),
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
CREATE UNIQUE INDEX site_member_once ON site_member (site_id, person_id)
  WHERE deleted_at IS NULL;
CREATE INDEX site_member_person_idx ON site_member (person_id)
  WHERE deleted_at IS NULL;
SELECT hum_attach_record_table('site_member');

-- change_id is the device's idempotency key: a change sent twice is stored once.
CREATE TABLE sync_change (
  change_id text PRIMARY KEY CHECK (length(change_id) BETWEEN 1 AND 200),
  site_id uuid NOT NULL,
  device_id text NOT NULL,
  person_id text NOT NULL,
  table_name text NOT NULL,
  record_id uuid NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('applied', 'merged', 'conflict', 'refused')),
  response jsonb NOT NULL,
  payload jsonb NOT NULL,
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor()
);
CREATE INDEX sync_change_record_idx ON sync_change (table_name, record_id);
CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON sync_change
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON sync_change
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();

-- route is where the conflict waits for a person; the review queue (#77)
-- adds its value here.
CREATE TABLE sync_conflict (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  table_name text NOT NULL,
  record_id uuid NOT NULL,
  field text NOT NULL,
  base_value jsonb NOT NULL,
  server_value jsonb NOT NULL,
  client_value jsonb NOT NULL,
  base_field_version integer NOT NULL,
  server_field_version integer NOT NULL,
  server_updated_by text NOT NULL,
  client_person_id text NOT NULL,
  client_device_id text NOT NULL,
  change_id text NOT NULL REFERENCES sync_change (change_id) DEFERRABLE INITIALLY DEFERRED,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  route text NOT NULL DEFAULT 'conflict_inbox' CHECK (route IN ('conflict_inbox')),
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
CREATE INDEX sync_conflict_site_sync_idx ON sync_conflict (site_id, sync_seq);
CREATE INDEX sync_conflict_open_idx ON sync_conflict (table_name, record_id)
  WHERE status = 'open';
SELECT hum_attach_record_table('sync_conflict');
