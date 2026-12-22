-- One person's dismissed observation on each PM or report chart (#1279,
-- #1300). 0125's table holds one Backlog count per person and site, so it
-- can't. `subject` is a digest of what the chart asks. The figures are
-- redacted in the audit trail, like the report results they come from.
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
    WHEN 'chart_insight_dismissal' THEN ARRAY['observation']
    ELSE ARRAY[]::text[]
  END
$$;

CREATE TABLE chart_insight_dismissal (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  person_id uuid NOT NULL REFERENCES person (id),
  subject text NOT NULL CHECK (subject ~ '^[0-9a-f]{64}$'),
  as_of timestamptz NOT NULL,
  observation jsonb NOT NULL CHECK (jsonb_typeof(observation) = 'object'),
  UNIQUE (site_id, person_id, subject),
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz CHECK (deleted_at IS NULL),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT ''
);
CREATE TRIGGER hum_a_report_rules
  BEFORE INSERT OR UPDATE ON chart_insight_dismissal
  FOR EACH ROW EXECUTE FUNCTION hum_report_rules();
SELECT hum_attach_record_table('chart_insight_dismissal');
