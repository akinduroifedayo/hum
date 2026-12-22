-- A handover's PDF is a report export (#1297, #1298). `handover_digest` is a
-- hash of the handover as it was checked when the export started: a file whose
-- handover no longer checks out the same isn't handed over. It is redacted
-- because a short remark could be guessed from its hash.
--
-- 0142 replaced 0138's list without `report_export`; this one has both.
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
    WHEN 'report_export' THEN ARRAY['content', 'handover_digest']
    WHEN 'report_handover' THEN ARRAY['commentary']
    WHEN 'report_handover_line' THEN ARRAY['figure', 'note']
    ELSE ARRAY[]::text[]
  END
$$;

-- `handover_id` has no foreign key: its lock would wait on a save that waits
-- on a revocation that waits for the run this export holds (see 0138). The
-- trigger below checks it instead. A handover's `charts` are the ones its
-- lines cite, so commentary alone has none.
ALTER TABLE report_export
  ADD COLUMN handover_id uuid,
  ADD COLUMN handover_digest text,
  DROP CONSTRAINT report_export_charts_check,
  ADD CONSTRAINT report_export_charts_check CHECK (
    cardinality(charts) <= 20
    AND (cardinality(charts) > 0 OR handover_id IS NOT NULL)),
  ADD CONSTRAINT report_export_handover CHECK (
    (handover_id IS NULL) = (handover_digest IS NULL)
    AND (handover_id IS NULL OR format = 'pdf'));

-- 0138's rules, plus: a handover is its own person's, still open, and of the
-- run's report, and an export keeps the one it was made from.
CREATE OR REPLACE FUNCTION hum_report_export_rules() RETURNS trigger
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
    IF NEW.handover_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM report_handover h JOIN report_run r ON r.id = NEW.run_id
      WHERE h.id = NEW.handover_id AND h.deleted_at IS NULL
        AND h.site_id = NEW.site_id AND h.person_id = NEW.person_id
        AND h.report_id IS NOT DISTINCT FROM r.report_id
    ) THEN
      RAISE EXCEPTION 'report_handover_not_open';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.site_id, NEW.person_id, NEW.run_id, NEW.format, NEW.handoff,
      NEW.charts, NEW.record_count, NEW.labour_view,
      NEW.handover_id, NEW.handover_digest)
     IS DISTINCT FROM
     (OLD.site_id, OLD.person_id, OLD.run_id, OLD.format, OLD.handoff,
      OLD.charts, OLD.record_count, OLD.labour_view,
      OLD.handover_id, OLD.handover_digest)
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
