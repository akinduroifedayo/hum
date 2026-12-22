-- A person's own reports (#1266): definitions, their named views, templates
-- and prepared results. Private, so the tables stay out of SYNC_REGISTRY and
-- out of the tables the site's audit trail lists. An id stays the same across
-- changes, and `version` is the revision a save is checked against.
CREATE OR REPLACE FUNCTION hum_redacted_columns(table_name text) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE table_name
    WHEN 'login' THEN ARRAY['password_hash', 'link_hash']
    WHEN 'auth_session' THEN ARRAY['token_hash']
    WHEN 'audit_export' THEN ARRAY['content']
    WHEN 'site_ai_setting' THEN ARRAY['secret', 'secret_last4']
    WHEN 'equipment_flag_photo' THEN ARRAY['data']
    WHEN 'media_part' THEN ARRAY['data']
    WHEN 'document_part' THEN ARRAY['data']
    WHEN 'request' THEN ARRAY['token_hash', 'device_hash', 'ip_hash']
    WHEN 'media' THEN ARRAY['peaks']
    WHEN 'site_mail_setting' THEN ARRAY['password_ciphertext']
    WHEN 'time_sheet_export' THEN ARRAY['content']
    WHEN 'request_email' THEN ARRAY['address']
    WHEN 'agent_key' THEN ARRAY['key_hash']
    WHEN 'report_run' THEN ARRAY['content']
    ELSE ARRAY[]::text[]
  END
$$;

CREATE TABLE report (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  person_id uuid NOT NULL REFERENCES person (id),
  name text NOT NULL
    CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 80),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT report_at_site UNIQUE (id, site_id)
);
CREATE UNIQUE INDEX report_name_once
  ON report (site_id, person_id, lower(name)) WHERE deleted_at IS NULL;

CREATE TABLE report_view (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  person_id uuid NOT NULL REFERENCES person (id),
  report_id uuid NOT NULL,
  name text NOT NULL
    CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 80),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT report_view_report
    FOREIGN KEY (report_id, site_id) REFERENCES report (id, site_id)
);
CREATE UNIQUE INDEX report_view_name_once
  ON report_view (report_id, person_id, lower(name)) WHERE deleted_at IS NULL;

-- A template belongs to the company, not a site: its owner uses it at any
-- site they can read, and it never says which site it came from.
CREATE TABLE report_template (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisation (id),
  person_id uuid NOT NULL REFERENCES person (id),
  name text NOT NULL
    CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 80),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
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
CREATE UNIQUE INDEX report_template_name_once
  ON report_template (organisation_id, person_id, lower(name))
  WHERE deleted_at IS NULL;

-- One preparation of a report's results. `content` holds them only while
-- ready, apart from the definition, until they expire.
CREATE TABLE report_run (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  person_id uuid NOT NULL REFERENCES person (id),
  report_id uuid,
  name text NOT NULL
    CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 80),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  state text NOT NULL DEFAULT 'running'
    CHECK (state IN ('running', 'ready', 'failed', 'cancelled', 'expired')),
  charts_done integer NOT NULL DEFAULT 0,
  charts_total integer NOT NULL CHECK (charts_total > 0),
  background boolean NOT NULL DEFAULT false,
  finished_at timestamptz,
  expires_at timestamptz,
  content jsonb,
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT report_run_report
    FOREIGN KEY (report_id, site_id) REFERENCES report (id, site_id),
  CONSTRAINT report_run_progress
    CHECK (charts_done BETWEEN 0 AND charts_total),
  CONSTRAINT report_run_finished
    CHECK ((state = 'running') = (finished_at IS NULL)),
  CONSTRAINT report_run_expires
    CHECK ((state IN ('ready', 'expired')) = (expires_at IS NOT NULL)),
  CONSTRAINT report_run_content
    CHECK ((state = 'ready') = (content IS NOT NULL))
);
CREATE UNIQUE INDEX report_run_one_active ON report_run (person_id)
  WHERE state = 'running';
CREATE INDEX report_run_expiry_idx ON report_run (expires_at)
  WHERE state = 'ready';

CREATE FUNCTION hum_report_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  made jsonb := to_jsonb(NEW);
  kept jsonb;
  fixed text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    kept := to_jsonb(OLD);
    FOREACH fixed IN ARRAY
      ARRAY['site_id', 'organisation_id', 'person_id', 'report_id'] LOOP
      IF made -> fixed IS DISTINCT FROM kept -> fixed THEN
        RAISE EXCEPTION 'report_scope_kept';
      END IF;
    END LOOP;
    -- Hum moves a person's run on; it changes nothing else of theirs.
    IF TG_TABLE_NAME = 'report_run'
       AND hum_current_actor() = 'system:reports' THEN
      RETURN NEW;
    END IF;
  END IF;
  IF NEW.person_id::text <> hum_current_actor() THEN
    RAISE EXCEPTION 'report_not_owner';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_report_rules BEFORE INSERT OR UPDATE ON report
  FOR EACH ROW EXECUTE FUNCTION hum_report_rules();
CREATE TRIGGER hum_a_report_rules BEFORE INSERT OR UPDATE ON report_view
  FOR EACH ROW EXECUTE FUNCTION hum_report_rules();
CREATE TRIGGER hum_a_report_rules BEFORE INSERT OR UPDATE ON report_template
  FOR EACH ROW EXECUTE FUNCTION hum_report_rules();
CREATE TRIGGER hum_a_report_rules BEFORE INSERT OR UPDATE ON report_run
  FOR EACH ROW EXECUTE FUNCTION hum_report_rules();

SELECT hum_attach_record_table('report');
SELECT hum_attach_record_table('report_view');
SELECT hum_attach_record_table('report_template');
SELECT hum_attach_record_table('report_run');
