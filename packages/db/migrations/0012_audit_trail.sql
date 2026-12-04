-- Snapshot attribution and scope on new audit entries. Keep earlier entries intact.

ALTER TABLE audit_entry
  ADD COLUMN actor_name text,
  ADD COLUMN actor_role text CHECK (actor_role IN ('Requester', 'Viewer',
    'Technician', 'Team lead', 'Planner', 'Storekeeper', 'Supervisor',
    'Manager', 'Admin')),
  ADD COLUMN actor_company_role boolean,
  ADD COLUMN source text CHECK (source IN ('person', 'hum', 'import', 'sensor_feed', 'agent')),
  ADD COLUMN device_id text CHECK (length(device_id) BETWEEN 1 AND 200),
  ADD COLUMN change_id text CHECK (length(change_id) BETWEEN 1 AND 200),
  ADD COLUMN made_at timestamptz,
  ADD COLUMN made_offline boolean,
  ADD CONSTRAINT audit_entry_role_with_level
    CHECK ((actor_role IS NULL) = (actor_company_role IS NULL)),
  ADD CONSTRAINT audit_entry_made_on_device
    CHECK (made_at IS NULL OR device_id IS NOT NULL);

CREATE FUNCTION hum_audit_context() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  role text := nullif(current_setting('hum.actor_role', true), '');
  made text := nullif(current_setting('hum.made_at', true), '');
BEGIN
  NEW.actor_name := NULL;
  IF actor ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    IF made IS NOT NULL AND made::timestamptz <= NEW.created_at THEN
      SELECT e.after_value ->> 'name' INTO NEW.actor_name
      FROM audit_entry e
      WHERE e.table_name = 'person' AND e.record_id = actor::uuid
        AND e.created_at <= made::timestamptz
      ORDER BY e.created_at DESC, e.id DESC LIMIT 1;
    END IF;
    IF NEW.actor_name IS NULL THEN
      SELECT p.name INTO NEW.actor_name FROM person p WHERE p.id = actor::uuid;
    END IF;
  END IF;
  NEW.actor_role := role;
  NEW.actor_company_role := CASE WHEN role IS NULL THEN NULL
    ELSE current_setting('hum.actor_company_role', true) = 'true' END;
  NEW.source := CASE WHEN NEW.table_name = 'sign_in_failure' THEN 'hum'
    ELSE coalesce(nullif(current_setting('hum.source', true), ''), 'person') END;
  NEW.device_id := nullif(current_setting('hum.device_id', true), '');
  NEW.change_id := nullif(current_setting('hum.change_id', true), '');
  NEW.made_at := made::timestamptz;
  NEW.made_offline := nullif(current_setting('hum.made_offline', true), '')::boolean;
  RETURN NEW;
END;
$$;

CREATE TRIGGER hum_audit_context BEFORE INSERT ON audit_entry
  FOR EACH ROW EXECUTE FUNCTION hum_audit_context();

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
  ELSIF after_row ? 'site_id' THEN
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

-- An audit export prepared in the background (DESIGN.md, Background
-- export): one running per person, the file kept 7 days. The file never
-- reaches the audit trail.
CREATE OR REPLACE FUNCTION hum_redacted_columns(table_name text) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE table_name
    WHEN 'login' THEN ARRAY['password_hash', 'link_hash']
    WHEN 'auth_session' THEN ARRAY['token_hash']
    WHEN 'audit_export' THEN ARRAY['content']
    ELSE ARRAY[]::text[]
  END
$$;

CREATE TABLE audit_export (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  person_id uuid NOT NULL REFERENCES person (id),
  filter jsonb NOT NULL,
  -- Prepared for an Admin, so it holds emails; only an Admin downloads it.
  with_emails boolean NOT NULL,
  state text NOT NULL DEFAULT 'preparing' CHECK (state IN ('preparing', 'ready', 'failed')),
  entry_count integer NOT NULL CHECK (entry_count >= 0),
  finished_at timestamptz,
  expires_at timestamptz,
  content text,
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT audit_export_finished CHECK ((state = 'preparing') = (finished_at IS NULL)),
  CONSTRAINT audit_export_ready_expires CHECK ((state = 'ready') = (expires_at IS NOT NULL)),
  CONSTRAINT audit_export_content_ready CHECK (content IS NULL OR state = 'ready')
);
CREATE UNIQUE INDEX audit_export_one_running ON audit_export (person_id)
  WHERE state = 'preparing' AND deleted_at IS NULL;
CREATE INDEX audit_export_person_site_idx ON audit_export (person_id, site_id, created_at DESC);
CREATE INDEX audit_export_expiry_idx ON audit_export (expires_at)
  WHERE deleted_at IS NULL AND content IS NOT NULL;
SELECT hum_attach_record_table('audit_export');
