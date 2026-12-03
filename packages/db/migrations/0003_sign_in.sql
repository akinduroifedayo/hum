-- Sign in and first run (#64): site codes, people, logins, sessions and
-- failed sign-in tries.
--
-- Secrets never reach the audit trail: hum_redacted_columns() names columns
-- whose before and after values show "[redacted]". hum_quiet_columns() names
-- columns whose changes alone write no audit entry (session touches).

-- The site's short code, shown on the site badge. Existing rows get S1, S2…
ALTER TABLE site ADD COLUMN code text;
SELECT set_config('hum.actor', 'system:migration', true);
UPDATE site s SET code = 'S' || r.n
FROM (SELECT id, row_number() OVER (PARTITION BY organisation_id ORDER BY created_at, id) AS n
      FROM site) r
WHERE r.id = s.id;
ALTER TABLE site ALTER COLUMN code SET NOT NULL;
ALTER TABLE site ADD CONSTRAINT site_code_format CHECK (code ~ '^[A-Z0-9-]{1,10}$');
CREATE UNIQUE INDEX site_code_once ON site (organisation_id, code) WHERE deleted_at IS NULL;

CREATE FUNCTION hum_redacted_columns(table_name text) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE table_name
    WHEN 'login' THEN ARRAY['password_hash']
    WHEN 'auth_session' THEN ARRAY['token_hash']
    ELSE ARRAY[]::text[]
  END
$$;

CREATE FUNCTION hum_quiet_columns(table_name text) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE table_name
    WHEN 'auth_session' THEN ARRAY['last_seen_at']
    ELSE ARRAY[]::text[]
  END
$$;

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

-- A person in the organisation. company_role is their company-level role
-- (Foundation rule 10: at most one); site roles come with #66 and #67.
CREATE TABLE person (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisation (id),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  company_role text CHECK (company_role IN ('Requester', 'Viewer', 'Technician',
    'Team lead', 'Planner', 'Storekeeper', 'Supervisor', 'Manager', 'Admin')),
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
CREATE INDEX person_organisation_idx ON person (organisation_id);
SELECT hum_attach_record_table('person');

-- How a person signs in. The email is stored trimmed and lower-cased and
-- stays with the person after their access ends (Foundation rule 10).
CREATE TABLE login (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisation (id),
  person_id uuid NOT NULL REFERENCES person (id),
  email text NOT NULL CHECK (email = lower(btrim(email)) AND email ~ '^[^@\s]+@[^@\s]+$'
                             AND length(email) <= 254),
  password_hash text NOT NULL CHECK (password_hash LIKE 'scrypt$%'),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT login_person_once UNIQUE (person_id),
  CONSTRAINT login_email_once UNIQUE (organisation_id, email)
);
SELECT hum_attach_record_table('login');

-- A signed-in device. Only the SHA-256 of the token is kept. Ending a
-- session removes it, with the reason set in the same write.
CREATE TABLE auth_session (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisation (id),
  person_id uuid NOT NULL REFERENCES person (id),
  device_id text NOT NULL CHECK (length(device_id) BETWEEN 1 AND 200),
  client text NOT NULL CHECK (client IN ('web', 'phone')),
  token_hash text NOT NULL CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  last_seen_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ended_reason text CHECK (ended_reason IN ('signed_out', 'idle')),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT auth_session_token_once UNIQUE (token_hash),
  CONSTRAINT auth_session_ended_with_reason CHECK ((deleted_at IS NULL) = (ended_reason IS NULL))
);
CREATE INDEX auth_session_person_idx ON auth_session (person_id) WHERE deleted_at IS NULL;
SELECT hum_attach_record_table('auth_session');

-- One failed sign-in try. person_id is null when no login has the email.
-- Add-only; each row is also an audit entry.
CREATE TABLE sign_in_failure (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisation (id),
  email text NOT NULL CHECK (length(email) BETWEEN 1 AND 320),
  person_id uuid REFERENCES person (id),
  device_id text CHECK (length(device_id) BETWEEN 1 AND 200),
  reason text NOT NULL CHECK (reason IN ('wrong_details', 'paused')),
  sync_seq bigint NOT NULL DEFAULT nextval('hum_sync_seq'),
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by text NOT NULL DEFAULT hum_current_actor()
);
CREATE INDEX sign_in_failure_lockout_idx ON sign_in_failure (organisation_id, email, created_at DESC)
  WHERE reason = 'wrong_details';
CREATE TRIGGER hum_add_only_no_change
  BEFORE UPDATE OR DELETE ON sign_in_failure
  FOR EACH ROW EXECUTE FUNCTION hum_add_only_no_change();
CREATE TRIGGER hum_add_only_no_truncate
  BEFORE TRUNCATE ON sign_in_failure
  FOR EACH STATEMENT EXECUTE FUNCTION hum_add_only_no_change();

CREATE FUNCTION hum_sign_in_failure_audit() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO audit_entry (organisation_id, site_id, table_name, record_id, action,
                           before_value, after_value, sync_seq, created_at, created_by)
  VALUES (NEW.organisation_id, NULL, TG_TABLE_NAME, NEW.id, 'create', NULL,
          to_jsonb(NEW), NEW.sync_seq, NEW.created_at, NEW.created_by);
  RETURN NULL;
END;
$$;
CREATE TRIGGER hum_sign_in_failure_audit AFTER INSERT ON sign_in_failure
  FOR EACH ROW EXECUTE FUNCTION hum_sign_in_failure_audit();
