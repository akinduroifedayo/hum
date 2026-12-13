-- Outside agents (#571; Free and paid rule 7, AI rule 7). An agent is a
-- person with no login: its roles are the person's company role and site
-- memberships, so every existing read and access check already applies to
-- it. `agent` marks the person; `agent_key` holds the keys it calls with.
-- Only a hash of a key is stored. Neither table syncs to phones.

-- `acts_for_id` null: a service account. Set: the agent acts for that person.
CREATE TABLE agent (
  id uuid PRIMARY KEY REFERENCES person (id),
  organisation_id uuid NOT NULL REFERENCES organisation (id),
  acts_for_id uuid REFERENCES person (id),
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
CREATE INDEX agent_organisation_idx ON agent (organisation_id);

-- A key is active until revoked, and a revoked key stays revoked. The
-- `last_used_at` and window columns change on every call, so they are quiet:
-- a call writes no audit entry.
CREATE TABLE agent_key (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisation (id),
  agent_id uuid NOT NULL REFERENCES agent (id),
  key_hash text NOT NULL CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  last_four text NOT NULL CHECK (length(last_four) = 4),
  revoked_at timestamptz,
  revoked_by text,
  last_used_at timestamptz,
  window_started_at timestamptz,
  window_calls integer NOT NULL DEFAULT 0 CHECK (window_calls >= 0),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT agent_key_hash_once UNIQUE (key_hash),
  CONSTRAINT agent_key_revoked_by CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
);
CREATE INDEX agent_key_agent_idx ON agent_key (agent_id);

-- plpgsql so a non-uuid actor ('system:…') is never cast.
CREATE FUNCTION hum_is_agent(who text) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF who IS NULL OR who !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN false;
  END IF;
  RETURN EXISTS (SELECT 1 FROM agent a WHERE a.id = who::uuid);
END;
$$;

-- An agent never signs in, so it never has a login (staff or guest).
CREATE FUNCTION hum_login_not_agent() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF hum_is_agent(NEW.person_id::text) THEN
    RAISE EXCEPTION 'agent_has_no_login';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_login_not_agent BEFORE INSERT OR UPDATE ON login
  FOR EACH ROW EXECUTE FUNCTION hum_login_not_agent();

-- An agent is a person of its organisation with no login. It acts for a
-- person of the same organisation who signs in as staff, never for itself,
-- another agent or a guest. Who it acts for never changes.
CREATE FUNCTION hum_agent_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM person p
                   WHERE p.id = NEW.id AND p.organisation_id = NEW.organisation_id) THEN
      RAISE EXCEPTION 'agent_not_person';
    END IF;
    IF EXISTS (SELECT 1 FROM login l WHERE l.person_id = NEW.id) THEN
      RAISE EXCEPTION 'agent_has_no_login';
    END IF;
    IF NEW.acts_for_id IS NOT NULL AND (
         NEW.acts_for_id = NEW.id
         OR hum_is_agent(NEW.acts_for_id::text)
         OR NOT EXISTS (
           SELECT 1 FROM person p JOIN login l ON l.person_id = p.id
           WHERE p.id = NEW.acts_for_id AND p.organisation_id = NEW.organisation_id
             AND l.kind = 'staff')) THEN
      RAISE EXCEPTION 'agent_acts_for_invalid';
    END IF;
  ELSIF (NEW.organisation_id, NEW.acts_for_id) IS DISTINCT FROM (OLD.organisation_id, OLD.acts_for_id) THEN
    RAISE EXCEPTION 'agent_fixed';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_agent_rules BEFORE INSERT OR UPDATE ON agent
  FOR EACH ROW EXECUTE FUNCTION hum_agent_rules();
SELECT hum_attach_record_table('agent');

-- A key belongs to an agent of its organisation; its hash, last four and
-- agent never change, it starts active, and once revoked it stays revoked.
-- It is never removed: revoking is how a key ends.
CREATE FUNCTION hum_agent_key_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM agent a
                   WHERE a.id = NEW.agent_id AND a.organisation_id = NEW.organisation_id) THEN
      RAISE EXCEPTION 'agent_key_not_agent';
    END IF;
    IF NEW.revoked_at IS NOT NULL THEN
      RAISE EXCEPTION 'agent_key_starts_active';
    END IF;
  ELSE
    IF (NEW.organisation_id, NEW.agent_id, NEW.key_hash, NEW.last_four)
       IS DISTINCT FROM (OLD.organisation_id, OLD.agent_id, OLD.key_hash, OLD.last_four) THEN
      RAISE EXCEPTION 'agent_key_fixed';
    END IF;
    IF OLD.revoked_at IS NOT NULL AND (NEW.revoked_at, NEW.revoked_by)
       IS DISTINCT FROM (OLD.revoked_at, OLD.revoked_by) THEN
      RAISE EXCEPTION 'agent_key_stays_revoked';
    END IF;
  END IF;
  IF NEW.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'agent_key_kept';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_agent_key_rules BEFORE INSERT OR UPDATE ON agent_key
  FOR EACH ROW EXECUTE FUNCTION hum_agent_key_rules();
SELECT hum_attach_record_table('agent_key');

-- An agent is never an assignee, lead or crew member, and never logs time:
-- every rule that asks "who may work here" goes through this function.
CREATE OR REPLACE FUNCTION hum_site_worker(site uuid, who text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM site_member m JOIN person p ON p.id::text = m.person_id
    WHERE m.site_id = site AND m.person_id = who AND m.deleted_at IS NULL
      AND m.roles && ARRAY['Technician', 'Team lead', 'Planner', 'Supervisor']
      AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM agent a WHERE a.id = p.id))
$$;

-- An agent's time is never costed, so it never has a labour rate.
CREATE FUNCTION hum_labour_rate_not_agent() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.kind = 'person' AND hum_is_agent(NEW.person_id::text) THEN
    RAISE EXCEPTION 'labour_rate_person_invalid';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_labour_rate_not_agent BEFORE INSERT ON labour_rate
  FOR EACH ROW EXECUTE FUNCTION hum_labour_rate_not_agent();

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
    ELSE ARRAY[]::text[]
  END
$$;

CREATE OR REPLACE FUNCTION hum_quiet_columns(table_name text) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE table_name
    WHEN 'auth_session' THEN ARRAY['last_seen_at']
    WHEN 'sync_conflict' THEN ARRAY['undo_until', 'undo_held_until']
    WHEN 'media_part' THEN ARRAY['data']
    WHEN 'agent_key' THEN ARRAY['last_used_at', 'window_started_at', 'window_calls']
    ELSE ARRAY[]::text[]
  END
$$;

-- A change made with an agent's key records source 'agent' unless the
-- server set a source of its own.
CREATE OR REPLACE FUNCTION hum_audit_context() RETURNS trigger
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
    ELSE coalesce(nullif(current_setting('hum.source', true), ''),
                  CASE WHEN hum_is_agent(actor) THEN 'agent' ELSE 'person' END) END;
  NEW.device_id := nullif(current_setting('hum.device_id', true), '');
  NEW.change_id := nullif(current_setting('hum.change_id', true), '');
  NEW.made_at := made::timestamptz;
  NEW.made_offline := nullif(current_setting('hum.made_offline', true), '')::boolean;
  RETURN NEW;
END;
$$;
