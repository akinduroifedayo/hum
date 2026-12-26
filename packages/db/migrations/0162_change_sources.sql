-- What made each change (#1464; Foundation rule 13, Automation rules 5 and
-- 10, Import rule 17). An outside program is an agent (AI) or an integration
-- (not AI): the same keys, roles, grants and proposals, told apart by `kind`,
-- which never changes. Every program added before this stays an agent, and no
-- audit entry written before this is touched.
ALTER TABLE agent ADD COLUMN kind text NOT NULL DEFAULT 'agent'
  CHECK (kind IN ('agent', 'integration'));

CREATE OR REPLACE FUNCTION hum_agent_rules() RETURNS trigger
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
  ELSIF (NEW.organisation_id, NEW.acts_for_id, NEW.kind)
        IS DISTINCT FROM (OLD.organisation_id, OLD.acts_for_id, OLD.kind) THEN
    RAISE EXCEPTION 'agent_fixed';
  END IF;
  RETURN NEW;
END;
$$;

-- The source of a change nobody named one for: what its actor is.
CREATE FUNCTION hum_actor_source(who text) RETURNS text
LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF who IS NULL OR who !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN 'person';
  END IF;
  RETURN coalesce((SELECT a.kind FROM agent a WHERE a.id = who::uuid), 'person');
END;
$$;

-- What made a change and who stands behind it: the automation rule and its
-- author, or the import batch and the person who ran it. Ids, names and role
-- are kept as they were, so a renamed or removed rule still reads as it did.
-- An automation rule is always named. An import may be unnamed: opening
-- balances have no batch.
ALTER TABLE audit_entry
  DROP CONSTRAINT audit_entry_source_check,
  ADD CONSTRAINT audit_entry_source_check CHECK (source IN
    ('person', 'hum', 'import', 'sensor_feed', 'agent', 'integration', 'automation_rule')),
  ADD COLUMN source_id uuid,
  ADD COLUMN source_name text CHECK (btrim(source_name) <> ''),
  ADD COLUMN source_by_id uuid,
  ADD COLUMN source_by_name text,
  ADD COLUMN source_by_role text CHECK (source_by_role IN ('Requester', 'Viewer',
    'Technician', 'Team lead', 'Planner', 'Storekeeper', 'Supervisor',
    'Manager', 'Admin')),
  ADD COLUMN source_by_company_role boolean,
  ADD CONSTRAINT audit_entry_source_named CHECK (
    num_nulls(source_id, source_name, source_by_id, source_by_name) IN (0, 4)
    AND (source_id IS NULL OR coalesce(source IN ('import', 'automation_rule'), false))
    AND (source IS DISTINCT FROM 'automation_rule' OR source_id IS NOT NULL)),
  ADD CONSTRAINT audit_entry_source_by_role CHECK (
    (source_by_role IS NULL) = (source_by_company_role IS NULL)
    AND (source_by_role IS NULL OR source_by_id IS NOT NULL));

CREATE OR REPLACE FUNCTION hum_audit_context() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor text := hum_current_actor();
  role text := nullif(current_setting('hum.actor_role', true), '');
  made text := nullif(current_setting('hum.made_at', true), '');
  named jsonb;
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
    ELSE coalesce(nullif(current_setting('hum.source', true), ''), hum_actor_source(actor)) END;
  -- A name counts only for the source it was set with, so a source set
  -- later in the transaction, Hum's own included, never carries it.
  named := nullif(current_setting('hum.source_named', true), '')::jsonb;
  IF named ->> 'kind' IS DISTINCT FROM NEW.source THEN
    named := NULL;
  END IF;
  NEW.source_id := (named ->> 'id')::uuid;
  NEW.source_name := named ->> 'name';
  NEW.source_by_id := (named ->> 'by_id')::uuid;
  NEW.source_by_role := named ->> 'by_role';
  NEW.source_by_company_role := (named ->> 'by_company_role')::boolean;
  -- Someone who isn't a person of this organisation leaves no name, which
  -- `audit_entry_source_named` refuses.
  NEW.source_by_name := (SELECT p.name FROM person p
    WHERE p.id = NEW.source_by_id AND p.organisation_id =
      coalesce(NEW.organisation_id, (NEW.after_value ->> 'organisation_id')::uuid)
      AND NOT hum_is_agent(p.id::text));
  NEW.grant_actions := CASE WHEN NEW.source IN ('agent', 'integration') THEN
    nullif(string_to_array(nullif(current_setting('hum.grant_actions', true), ''), ','), '{}') END;
  NEW.device_id := nullif(current_setting('hum.device_id', true), '');
  NEW.change_id := nullif(current_setting('hum.change_id', true), '');
  NEW.made_at := made::timestamptz;
  NEW.made_offline := nullif(current_setting('hum.made_offline', true), '')::boolean;
  RETURN NEW;
END;
$$;
