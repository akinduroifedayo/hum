-- Files made from report runs (#1297). Each row is one export: who asked,
-- which charts, how many records, and the file while it is kept. Private like
-- 0127's tables, so it stays out of SYNC_REGISTRY and the site's audit list.
-- The report is read through the run: a foreign key to `report` here would
-- wait on a revocation that is itself waiting for the run.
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
    WHEN 'report_export' THEN ARRAY['content']
    ELSE ARRAY[]::text[]
  END
$$;

CREATE TABLE report_export (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  person_id uuid NOT NULL REFERENCES person (id),
  run_id uuid NOT NULL REFERENCES report_run (id),
  format text NOT NULL CHECK (format IN ('pdf', 'summary_csv', 'detail_csv')),
  handoff text NOT NULL CHECK (handoff IN ('preview', 'download')),
  charts uuid[] NOT NULL CHECK (cardinality(charts) BETWEEN 1 AND 20),
  record_count integer NOT NULL CHECK (record_count >= 0),
  -- What its person saw of labour cost when it started, null without a cost
  -- chart. Someone who sees less now gets neither the file nor its count.
  labour_view text CHECK (labour_view IN ('none', 'cost', 'missing_rates')),
  state text NOT NULL DEFAULT 'preparing'
    CHECK (state IN ('preparing', 'ready', 'failed', 'cancelled', 'expired')),
  finished_at timestamptz,
  -- The last time the file was handed over; the audit trail keeps each one.
  retrieved_at timestamptz,
  content bytea,
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT report_export_finished
    CHECK ((state = 'preparing') = (finished_at IS NULL)),
  CONSTRAINT report_export_content
    CHECK ((state = 'ready') = (content IS NOT NULL))
);
CREATE INDEX report_export_run_idx ON report_export (run_id);
CREATE UNIQUE INDEX report_export_one_active ON report_export (person_id)
  WHERE state = 'preparing';

CREATE FUNCTION hum_report_export_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.person_id::text <> hum_current_actor()
       OR NEW.state <> 'preparing'
       OR NOT EXISTS (SELECT 1 FROM report_run r
                      WHERE r.id = NEW.run_id AND r.site_id = NEW.site_id
                        AND r.person_id = NEW.person_id AND r.state = 'ready') THEN
      RAISE EXCEPTION 'report_not_owner';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.site_id, NEW.person_id, NEW.run_id, NEW.format, NEW.handoff,
      NEW.charts, NEW.record_count, NEW.labour_view)
     IS DISTINCT FROM
     (OLD.site_id, OLD.person_id, OLD.run_id, OLD.format, OLD.handoff,
      OLD.charts, OLD.record_count, OLD.labour_view)
     OR (NEW.state = OLD.state AND NEW.content IS DISTINCT FROM OLD.content)
     OR (NEW.state <> OLD.state AND OLD.state <> 'preparing'
         AND NOT (OLD.state = 'ready' AND NEW.state = 'expired')) THEN
    RAISE EXCEPTION 'report_export_fixed';
  END IF;
  -- Hum finishes an export; its person only cancels or retrieves it.
  IF hum_current_actor() <> 'system:reports'
     AND (NEW.person_id::text <> hum_current_actor()
          OR NEW.state NOT IN (OLD.state, 'cancelled')) THEN
    RAISE EXCEPTION 'report_not_owner';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hum_a_report_export_rules BEFORE INSERT OR UPDATE ON report_export
  FOR EACH ROW EXECUTE FUNCTION hum_report_export_rules();

-- A run's files go when its results do: at expiry, or when its person loses
-- the site or the report (0136, 0137, 0139). `system:reports` is the actor for
-- both.
CREATE FUNCTION hum_end_report_exports() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE report_export
  SET state = CASE state WHEN 'ready' THEN 'expired' ELSE 'failed' END,
      finished_at = coalesce(finished_at, clock_timestamp()),
      content = NULL
  WHERE run_id = NEW.id AND state IN ('preparing', 'ready');
  RETURN NULL;
END;
$$;
CREATE TRIGGER hum_z_end_report_exports AFTER UPDATE OF state ON report_run
  FOR EACH ROW WHEN (OLD.state = 'ready' AND NEW.state <> 'ready')
  EXECUTE FUNCTION hum_end_report_exports();

SELECT hum_attach_record_table('report_export');
