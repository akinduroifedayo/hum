-- Direct-write grants and read-only for outside agents (#573; AI rules 4, 6
-- and 7, Foundation rule 10). A grant is one Role table row at one site: on
-- is a live row, off is a removed row, on again restores it, so the audit
-- trail records each switch. It works only while the agent's role at that
-- site holds the row; the server reads both at write time. Read-only is two
-- columns on the agent and leaves its grants as they are, so they come back
-- when it is switched off. Neither syncs to phones.

CREATE TABLE agent_grant (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  agent_id uuid NOT NULL REFERENCES agent (id),
  action text NOT NULL
    CHECK (action IN ('planWorkOrders', 'editWorkOrders', 'overridePriority')),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT agent_grant_once UNIQUE (agent_id, site_id, action)
);
CREATE INDEX agent_grant_site_idx ON agent_grant (site_id);

-- A grant is given by a person to an agent of the site's organisation, and
-- what it grants, to whom and where never changes.
CREATE FUNCTION hum_agent_grant_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF hum_is_agent(hum_current_actor()) THEN
    RAISE EXCEPTION 'agent_grant_by_person';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM agent a JOIN site s ON s.organisation_id = a.organisation_id
                   WHERE a.id = NEW.agent_id AND s.id = NEW.site_id) THEN
      RAISE EXCEPTION 'agent_grant_wrong_organisation';
    END IF;
  ELSIF (NEW.agent_id, NEW.site_id, NEW.action)
        IS DISTINCT FROM (OLD.agent_id, OLD.site_id, OLD.action) THEN
    RAISE EXCEPTION 'agent_grant_fixed';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_agent_grant_rules BEFORE INSERT OR UPDATE ON agent_grant
  FOR EACH ROW EXECUTE FUNCTION hum_agent_grant_rules();
SELECT hum_attach_record_table('agent_grant');

ALTER TABLE agent
  ADD COLUMN read_only_at timestamptz,
  ADD COLUMN read_only_by uuid REFERENCES person (id),
  ADD CONSTRAINT agent_read_only_by CHECK ((read_only_at IS NULL) = (read_only_by IS NULL));

-- Only a person switches read-only, and the person named is not an agent.
CREATE FUNCTION hum_agent_read_only_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND NEW.read_only_at IS NOT NULL)
     OR (TG_OP = 'UPDATE' AND (NEW.read_only_at, NEW.read_only_by)
         IS DISTINCT FROM (OLD.read_only_at, OLD.read_only_by)) THEN
    IF hum_is_agent(hum_current_actor())
       OR (NEW.read_only_by IS NOT NULL AND hum_is_agent(NEW.read_only_by::text)) THEN
      RAISE EXCEPTION 'agent_read_only_by_person';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_agent_read_only_rules BEFORE INSERT OR UPDATE ON agent
  FOR EACH ROW EXECUTE FUNCTION hum_agent_read_only_rules();

-- The Role table rows a granted write used, set by the server around that
-- write only. Read only for an agent's entry, so a stray setting can never
-- mark a person's change.
ALTER TABLE audit_entry ADD COLUMN grant_actions text[];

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
  NEW.grant_actions := CASE WHEN NEW.source = 'agent' THEN
    nullif(string_to_array(nullif(current_setting('hum.grant_actions', true), ''), ','), '{}') END;
  NEW.device_id := nullif(current_setting('hum.device_id', true), '');
  NEW.change_id := nullif(current_setting('hum.change_id', true), '');
  NEW.made_at := made::timestamptz;
  NEW.made_offline := nullif(current_setting('hum.made_offline', true), '')::boolean;
  RETURN NEW;
END;
$$;

-- The granted writes of an agent, newest first, for Last activity and the
-- field marks.
CREATE INDEX audit_entry_grant_idx ON audit_entry (created_by, created_at DESC)
  WHERE grant_actions IS NOT NULL;
