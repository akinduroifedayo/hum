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
    ELSE ARRAY[]::text[]
  END
$$;

CREATE TABLE time_sheet_export (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES site (id),
  person_id uuid NOT NULL REFERENCES person (id),
  press_id uuid NOT NULL,
  period_from date NOT NULL,
  period_to date NOT NULL CHECK (period_to >= period_from),
  people uuid[] CHECK (people IS NULL OR cardinality(people) > 0),
  decision text NOT NULL CHECK (decision IN ('accepted', 'refused')),
  admitted bigint GENERATED ALWAYS AS IDENTITY,
  state text CHECK (state IN ('counting', 'preparing', 'empty', 'ready', 'failed', 'expired')),
  with_no_rate boolean NOT NULL,
  entry_count integer CHECK (entry_count >= 0),
  finished_at timestamptz,
  expires_at timestamptz,
  content text,
  version integer NOT NULL DEFAULT 1,
  field_versions jsonb NOT NULL DEFAULT '{}'::jsonb,
  sync_seq bigint NOT NULL DEFAULT 0,
  sync_txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  CONSTRAINT time_sheet_export_press UNIQUE (person_id, press_id),
  CONSTRAINT time_sheet_export_decided CHECK ((decision = 'accepted') = (state IS NOT NULL)),
  CONSTRAINT time_sheet_export_counted CHECK (
    state NOT IN ('preparing', 'empty', 'ready', 'expired') OR entry_count IS NOT NULL),
  CONSTRAINT time_sheet_export_empty CHECK (state <> 'empty' OR entry_count = 0),
  CONSTRAINT time_sheet_export_finished CHECK (
    (state IN ('empty', 'ready', 'failed', 'expired')) = (finished_at IS NOT NULL)),
  CONSTRAINT time_sheet_export_expires CHECK (
    (state IN ('ready', 'expired')) = (expires_at IS NOT NULL)),
  CONSTRAINT time_sheet_export_content CHECK ((state IS NOT DISTINCT FROM 'ready') = (content IS NOT NULL))
);
-- One active export per person, across sites (#691 rule 3).
CREATE UNIQUE INDEX time_sheet_export_one_active ON time_sheet_export (person_id)
  WHERE state IN ('counting', 'preparing');
CREATE INDEX time_sheet_export_latest_idx ON time_sheet_export (person_id, site_id, admitted DESC)
  WHERE decision = 'accepted';
CREATE INDEX time_sheet_export_expiry_idx ON time_sheet_export (expires_at)
  WHERE state = 'ready';
SELECT hum_attach_record_table('time_sheet_export');
