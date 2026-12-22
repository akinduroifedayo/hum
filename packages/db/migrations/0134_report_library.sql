-- How each person organizes the reports they can open (#1288): folders, who a
-- folder is shared with, and one entry per person and report. None of it
-- gives access to a report: only `hum_report_access` says who may open one.
-- Private like 0127's tables, so these stay out of SYNC_REGISTRY and the
-- site's audit list. Opening a report is not a change, so it is not audited.
CREATE OR REPLACE FUNCTION hum_quiet_columns(table_name text) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE table_name
    WHEN 'auth_session' THEN ARRAY['last_seen_at']
    WHEN 'sync_conflict' THEN ARRAY['undo_until', 'undo_held_until']
    WHEN 'media_part' THEN ARRAY['data']
    WHEN 'agent_key' THEN ARRAY['last_used_at', 'window_started_at', 'window_calls']
    WHEN 'agent_proposal' THEN ARRAY['undo_until', 'undo_held_until']
    WHEN 'report_library_entry' THEN ARRAY['opened_at']
    ELSE ARRAY[]::text[]
  END
$$;

CREATE TABLE report_folder (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  person_id uuid NOT NULL REFERENCES person (id),
  name text NOT NULL
    CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 80),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT report_folder_at_site UNIQUE (id, site_id),
  CONSTRAINT report_folder_of_person UNIQUE (id, site_id, person_id)
);
CREATE UNIQUE INDEX report_folder_name_once
  ON report_folder (site_id, person_id, lower(name)) WHERE deleted_at IS NULL;

CREATE TABLE report_folder_share (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  folder_id uuid NOT NULL,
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
  CONSTRAINT report_folder_share_folder
    FOREIGN KEY (folder_id, site_id) REFERENCES report_folder (id, site_id)
);
CREATE UNIQUE INDEX report_folder_share_once
  ON report_folder_share (folder_id, person_id) WHERE deleted_at IS NULL;

-- `folder_id` names one of the person's own folders. It stays when the folder
-- is removed, and the report then reads as in no folder.
CREATE TABLE report_library_entry (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  person_id uuid NOT NULL REFERENCES person (id),
  report_id uuid NOT NULL,
  folder_id uuid,
  favorite boolean NOT NULL DEFAULT false,
  tags text[] NOT NULL DEFAULT '{}'
    CHECK (cardinality(tags) <= 20 AND array_position(tags, NULL) IS NULL),
  opened_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT report_library_entry_once UNIQUE (report_id, person_id),
  CONSTRAINT report_library_entry_report
    FOREIGN KEY (report_id, site_id) REFERENCES report (id, site_id),
  CONSTRAINT report_library_entry_folder
    FOREIGN KEY (folder_id, site_id, person_id)
    REFERENCES report_folder (id, site_id, person_id)
);

-- What a person may do with a folder now: `owner`, `viewer`, or null for
-- nothing. It says nothing about the reports in it.
CREATE FUNCTION hum_report_folder_access(wanted uuid, reader uuid) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN f.person_id = reader THEN 'owner' ELSE 'viewer' END
  FROM report_folder f
  WHERE f.id = wanted AND f.deleted_at IS NULL
    AND (f.person_id = reader
      OR EXISTS (SELECT 1 FROM report_folder_share s
                 WHERE s.folder_id = f.id AND s.person_id = reader
                   AND s.deleted_at IS NULL))
$$;

CREATE TRIGGER hum_a_report_rules BEFORE INSERT OR UPDATE ON report_folder
  FOR EACH ROW EXECUTE FUNCTION hum_report_rules();
CREATE TRIGGER hum_a_report_rules BEFORE INSERT OR UPDATE ON report_library_entry
  FOR EACH ROW EXECUTE FUNCTION hum_report_rules();

CREATE FUNCTION hum_report_folder_share_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  held_by uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id, NEW.folder_id, NEW.person_id)
     IS DISTINCT FROM (OLD.site_id, OLD.folder_id, OLD.person_id) THEN
    RAISE EXCEPTION 'report_scope_kept';
  END IF;
  SELECT f.person_id INTO held_by FROM report_folder f WHERE f.id = NEW.folder_id;
  IF held_by::text IS DISTINCT FROM hum_current_actor() THEN
    RAISE EXCEPTION 'report_not_owner';
  END IF;
  IF NEW.person_id = held_by THEN
    RAISE EXCEPTION 'report_owner_granted';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_report_folder_share_rules
  BEFORE INSERT OR UPDATE ON report_folder_share
  FOR EACH ROW EXECUTE FUNCTION hum_report_folder_share_rules();

SELECT hum_attach_record_table('report_folder');
SELECT hum_attach_record_table('report_folder_share');
SELECT hum_attach_record_table('report_library_entry');
