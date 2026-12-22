-- Overlapping access to reports (#1289). `report_grant` (0131) stays the
-- grant to one person; `report_audience` grants a crew, a role or the whole
-- site, and `report_block` shuts one person out whatever else reaches them.
-- Private like the other report tables, so both stay out of SYNC_REGISTRY and
-- the site's audit list; the audit trail records each change.
CREATE TABLE report_audience (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  report_id uuid NOT NULL,
  audience text NOT NULL CHECK (audience IN ('crew', 'role', 'site')),
  crew_id uuid REFERENCES site_crew (id),
  role text CHECK (role IN ('Requester', 'Viewer', 'Technician', 'Team lead',
    'Planner', 'Storekeeper', 'Supervisor', 'Manager', 'Admin')),
  access text NOT NULL CHECK (access IN ('viewer', 'editor')),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT report_audience_names_one
    CHECK ((audience = 'crew') = (crew_id IS NOT NULL)
      AND (audience = 'role') = (role IS NOT NULL)),
  CONSTRAINT report_audience_report
    FOREIGN KEY (report_id, site_id) REFERENCES report (id, site_id)
);
CREATE UNIQUE INDEX report_audience_once
  ON report_audience (report_id, audience, coalesce(crew_id::text, role, ''))
  WHERE deleted_at IS NULL;

CREATE TABLE report_block (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  report_id uuid NOT NULL,
  person_id uuid NOT NULL REFERENCES person (id),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT report_block_report
    FOREIGN KEY (report_id, site_id) REFERENCES report (id, site_id)
);
CREATE UNIQUE INDEX report_block_once
  ON report_block (report_id, person_id) WHERE deleted_at IS NULL;

CREATE FUNCTION hum_report_sharing_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  made jsonb := to_jsonb(NEW);
  kept jsonb;
  fixed text;
  held_by uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    kept := to_jsonb(OLD);
    FOREACH fixed IN ARRAY
      ARRAY['site_id', 'report_id', 'person_id', 'audience', 'crew_id', 'role'] LOOP
      IF made -> fixed IS DISTINCT FROM kept -> fixed THEN
        RAISE EXCEPTION 'report_scope_kept';
      END IF;
    END LOOP;
  END IF;
  SELECT r.person_id INTO held_by FROM report r WHERE r.id = NEW.report_id;
  IF held_by::text IS DISTINCT FROM hum_current_actor() THEN
    RAISE EXCEPTION 'report_not_owner';
  END IF;
  IF made ->> 'person_id' = held_by::text THEN
    RAISE EXCEPTION 'report_owner_blocked';
  END IF;
  IF made ->> 'crew_id' IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM site_crew c
                     WHERE c.id = (made ->> 'crew_id')::uuid
                       AND c.site_id = NEW.site_id) THEN
    RAISE EXCEPTION 'report_audience_crew';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_report_sharing_rules BEFORE INSERT OR UPDATE ON report_audience
  FOR EACH ROW EXECUTE FUNCTION hum_report_sharing_rules();
CREATE TRIGGER hum_a_report_sharing_rules BEFORE INSERT OR UPDATE ON report_block
  FOR EACH ROW EXECUTE FUNCTION hum_report_sharing_rules();

-- Every grant that reaches a person now, one row each, before any block. A
-- crew, role or site reaches only people with a live membership of the
-- report's site, never an agent; a company role alone is no membership.
CREATE FUNCTION hum_report_reach(wanted uuid)
RETURNS TABLE (person_id uuid, access text, audience text, crew_id uuid, role text)
LANGUAGE sql STABLE AS $$
  SELECT g.person_id, g.access, 'person'::text, NULL::uuid, NULL::text
  FROM report_grant g
  WHERE g.report_id = wanted AND g.deleted_at IS NULL
  UNION ALL
  SELECT p.id, a.access, a.audience, a.crew_id, a.role
  FROM report_audience a
  JOIN site_member m ON m.site_id = a.site_id AND m.deleted_at IS NULL
  JOIN person p ON p.id::text = m.person_id
    AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
  WHERE a.report_id = wanted AND a.deleted_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM agent bot WHERE bot.id = p.id)
    AND CASE a.audience
      WHEN 'site' THEN true
      WHEN 'role' THEN a.role = ANY (m.roles)
      ELSE EXISTS (SELECT 1 FROM site_crew c
                   WHERE c.id = a.crew_id AND c.deleted_at IS NULL
                     AND c.archived_at IS NULL AND c.member_ids ? m.person_id)
    END
$$;

-- As in 0131, now over every grant: the owner always, then nothing for a
-- blocked person, then the most any grant gives.
CREATE OR REPLACE FUNCTION hum_report_access(wanted uuid, reader uuid) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN r.person_id = reader THEN 'owner'
    WHEN EXISTS (SELECT 1 FROM report_block b
                 WHERE b.report_id = r.id AND b.person_id = reader
                   AND b.deleted_at IS NULL) THEN NULL
    ELSE (SELECT CASE WHEN bool_or(g.access = 'editor') THEN 'editor'
                      WHEN count(*) > 0 THEN 'viewer' END
          FROM hum_report_reach(r.id) g WHERE g.person_id = reader)
  END
  FROM report r
  WHERE r.id = wanted AND r.deleted_at IS NULL
$$;

-- 0131's rules, with an editor now anyone `hum_report_access` calls one.
CREATE OR REPLACE FUNCTION hum_report_rules() RETURNS trigger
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
    -- An editor publishes what the report shows; its name stays its owner's.
    IF TG_TABLE_NAME = 'report'
       AND made - 'definition' = kept - 'definition'
       AND hum_report_access(NEW.id, (SELECT p.id FROM person p
             WHERE p.id::text = hum_current_actor())) = 'editor' THEN
      RETURN NEW;
    END IF;
  END IF;
  IF NEW.person_id::text <> hum_current_actor() THEN
    RAISE EXCEPTION 'report_not_owner';
  END IF;
  RETURN NEW;
END;
$$;

SELECT hum_attach_record_table('report_audience');
SELECT hum_attach_record_table('report_block');
