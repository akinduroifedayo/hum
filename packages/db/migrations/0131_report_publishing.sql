-- Private drafts and individual sharing of reports (#1267). `report` holds
-- the published version, a draft holds one person's changes to it, and a
-- grant lets one person view or edit it. Private like 0127's tables, so these
-- stay out of SYNC_REGISTRY and the site's audit list. A draft's content is
-- redacted in the audit trail: autosave writes it often, and publishing
-- records it on `report`.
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
    WHEN 'report_draft' THEN ARRAY['name', 'definition']
    ELSE ARRAY[]::text[]
  END
$$;

CREATE TABLE report_grant (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  report_id uuid NOT NULL,
  person_id uuid NOT NULL REFERENCES person (id),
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
  CONSTRAINT report_grant_report
    FOREIGN KEY (report_id, site_id) REFERENCES report (id, site_id)
);
CREATE UNIQUE INDEX report_grant_once
  ON report_grant (report_id, person_id) WHERE deleted_at IS NULL;

-- `report_id` has no foreign key: the draft of a report never saved holds the
-- id the report gets when it is published. `published_revision` is the report
-- revision this draft became, so a repeated publish answers the same.
CREATE TABLE report_draft (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  person_id uuid NOT NULL REFERENCES person (id),
  report_id uuid NOT NULL,
  base_revision integer NOT NULL CHECK (base_revision >= 0),
  published_revision integer,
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
  CONSTRAINT report_draft_published
    CHECK (published_revision IS NULL OR deleted_at IS NOT NULL)
);
CREATE UNIQUE INDEX report_draft_one_open
  ON report_draft (report_id, person_id) WHERE deleted_at IS NULL;

-- What a person may do with a report now: `owner`, `editor`, `viewer`, or
-- null for nothing. Whether they may read its site is checked apart.
CREATE FUNCTION hum_report_access(wanted uuid, reader uuid) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN r.person_id = reader THEN 'owner' ELSE g.access END
  FROM report r
  LEFT JOIN report_grant g ON g.report_id = r.id AND g.person_id = reader
    AND g.deleted_at IS NULL
  WHERE r.id = wanted AND r.deleted_at IS NULL
$$;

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
       AND EXISTS (SELECT 1 FROM report_grant g
                   WHERE g.report_id = NEW.id AND g.access = 'editor'
                     AND g.person_id::text = hum_current_actor()
                     AND g.deleted_at IS NULL) THEN
      RETURN NEW;
    END IF;
  END IF;
  IF NEW.person_id::text <> hum_current_actor() THEN
    RAISE EXCEPTION 'report_not_owner';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_report_rules BEFORE INSERT OR UPDATE ON report_draft
  FOR EACH ROW EXECUTE FUNCTION hum_report_rules();

CREATE FUNCTION hum_report_grant_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  held_by uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.site_id, NEW.report_id, NEW.person_id)
     IS DISTINCT FROM (OLD.site_id, OLD.report_id, OLD.person_id) THEN
    RAISE EXCEPTION 'report_scope_kept';
  END IF;
  SELECT r.person_id INTO held_by FROM report r WHERE r.id = NEW.report_id;
  IF held_by::text IS DISTINCT FROM hum_current_actor() THEN
    RAISE EXCEPTION 'report_not_owner';
  END IF;
  IF NEW.person_id = held_by THEN
    RAISE EXCEPTION 'report_owner_granted';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_report_grant_rules BEFORE INSERT OR UPDATE ON report_grant
  FOR EACH ROW EXECUTE FUNCTION hum_report_grant_rules();

SELECT hum_attach_record_table('report_grant');
SELECT hum_attach_record_table('report_draft');
